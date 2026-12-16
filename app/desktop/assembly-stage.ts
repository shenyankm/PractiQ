import type { ArtifactReference, UnitCounts } from "../src/contracts.generated.js";
import type { AiStorage } from "./ai-storage.js";
import { UnitMergeConflict, type AssemblyUnit, type finishAssembly } from "./assembly-finish.js";
import { parseJson } from "./document-contract.js";
import type { DocumentStageContext } from "./document-runtime.js";
import type { DocumentStageOutput } from "./document-tasks.js";
import { invariant } from "./errors.js";
import { executionJson } from "./graph-store.js";
import type { StructuredOcr } from "./ocr-structures.js";
import { canonical } from "./questions.js";
import type { StructuredText } from "./text-structures.js";
import { UnitResults, type SavedUnit, type UnitIdentity, type UnitPayload } from "./unit-results.js";

type Assembly = ReturnType<typeof finishAssembly> & { cropArtifacts?: ArtifactReference[] };
interface AssemblySource {
  kind: "text" | "ocr";
  manifest: ArtifactReference;
  indexes(): number[];
  input(index: number): { identity: UnitIdentity; validate(payload: UnitPayload | null): void };
  merge(units: AssemblyUnit[]): Assembly | Promise<Assembly>;
}

async function readUnits(storage: AiStorage, context: DocumentStageContext, source: AssemblySource) {
  const { task } = context, stage = task.outputs.structure, manifest = stage?.manifest, ocr = source.kind === "ocr";
  const artifacts = new Set(stage?.artifacts.map(canonical));
  invariant(manifest?.mediaType === "application/json" && manifest.objectKey.startsWith(`practiq-agent/artifacts/${task.input.document.sha256}/structured-${source.kind}/`) && artifacts.has(canonical(manifest)),
    "UNIT_RESULT_INVALID", ocr ? "OCR assembly requires its completed structure manifest" : "Assembly requires its completed structured-text manifest");
  const structured = parseJson(storage.artifact(manifest)) as StructuredOcr | StructuredText, indexes = source.indexes();
  const keys = ["version", "taskId", "sourceSha256", "executionFingerprint", ocr ? "recognitionManifest" : "chunkManifest", "units"];
  invariant(structured !== null && typeof structured === "object" && Object.keys(structured).length === keys.length && keys.every(key => Object.hasOwn(structured, key))
    && structured.version === 1 && structured.taskId === task.id && structured.sourceSha256 === task.input.document.sha256 && structured.executionFingerprint === task.executionFingerprint
    && canonical("recognitionManifest" in structured ? structured.recognitionManifest : structured.chunkManifest) === canonical(source.manifest)
    && Array.isArray(structured.units) && structured.units.length === indexes.length,
    "UNIT_RESULT_INVALID", ocr ? "OCR structure manifest belongs to another source or execution" : "Structured-text manifest belongs to another source or execution");

  const results = new UnitResults(context.store, storage, task.id, task.input.document.sha256, task.executionFingerprint!);
  const units: AssemblyUnit[] = [], records: SavedUnit[] = [];
  for (const [position, declared] of structured.units.entries()) {
    context.execution.guard();
    const index = indexes[position], { identity, validate } = source.input(index);
    invariant(declared?.stage === identity.stage && declared.index === index && declared.inputDigest === identity.inputDigest && Number.isSafeInteger(declared.round) && declared.round >= 0 && declared.round <= task.retry,
      "UNIT_RESULT_INVALID", ocr ? "Saved OCR unit differs from its immutable page input" : "Saved unit differs from its immutable fragment input");
    const loaded = await results.get(identity);
    invariant(loaded, "UNIT_RESULT_INVALID", ocr ? "OCR page has no durable unit receipt" : "Structured unit has no durable receipt");
    const saved = loaded.record;
    // A durable rejection may precede a crash while the manifest still records success.
    invariant(canonical(saved) === canonical(declared) || saved.status === "rejected" && declared.status === "succeeded" && canonical({ ...saved, status: "succeeded", code: null }) === canonical(declared),
      "UNIT_RESULT_INVALID", ocr ? "Saved OCR unit changed after its manifest committed" : "Saved unit changed after its manifest committed");
    invariant(saved.status !== "unknown", "AI_RESULT_UNKNOWN", ocr ? "OCR page has an unresolved outcome" : "A model unit has an unresolved outcome");
    if (saved.resultRef) invariant(artifacts.has(canonical(saved.resultRef)), "INVALID_REFERENCE", ocr ? "OCR unit artifact does not belong to its completed structure stage" : "Unit artifact does not belong to the completed structure stage");
    if (saved.status === "succeeded") validate(loaded.payload);
    records.push(saved);
    units.push({ index, payload: saved.status === "succeeded" ? loaded.payload : null, failureCode: saved.code ?? undefined });
  }
  return { units, records, results };
}

// Count parsed units only. A failed crop does not make its source page a failed parse.
function progress({ total, succeeded }: UnitCounts) { return { total, succeeded, failed: total - succeeded, remaining: 0 }; }

export async function assembleStoredUnits(storage: AiStorage, context: DocumentStageContext, source: AssemblySource): Promise<DocumentStageOutput> {
  const { task, execution } = context, sha256 = task.input.document.sha256, ocr = source.kind === "ocr";
  const { units, records, results } = await readUnits(storage, context, source);
  let assembled: Assembly;
  for (;;) {
    try { assembled = await source.merge(units); break; }
    catch (error) {
      if (!(error instanceof UnitMergeConflict)) throw error;
      invariant(error.indexes.length, "UNIT_RESULT_INVALID", ocr ? "OCR merge rejection has no source page" : "Merge rejection has no source unit");
      for (const index of error.indexes) {
        execution.guard(false);
        const position = units.findIndex(unit => unit.index === index), record = records[position];
        invariant(units[position]?.payload && record?.status === "succeeded", "UNIT_RESULT_INVALID", ocr ? "OCR merge rejection does not identify a successful page" : "Merge rejection does not identify a successful source unit");
        await results.reject(record);
        units[position] = { index, payload: null, failureCode: "OUTPUT_INVALID" };
      }
    }
  }
  execution.guard(false);
  const result = await storage.putArtifact(Buffer.from(executionJson(assembled.result)), sha256, "result", task.retry, "application/json");
  const processing = await storage.putArtifact(Buffer.from(executionJson(assembled.processing)), sha256, "processing", task.retry, "application/json");
  execution.guard(false);
  const { failures, chunks, visuals } = assembled.processing;
  return { artifacts: [result, processing, ...(assembled.cropArtifacts ?? [])], result, processing, status: assembled.status, failures, progress: { chunks: progress(chunks), visuals: progress(visuals) } };
}
