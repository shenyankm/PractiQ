import type { ArtifactReference, UnitFailure } from "../src/contracts.generated.js";
import type { AiStorage } from "./ai-storage.js";
import { assembleStoredUnits } from "./assembly-stage.js";
import type { DocumentStageContext } from "./document-runtime.js";
import type { DocumentStageOutput } from "./document-tasks.js";
import { assembleOcrUnits } from "./ocr-assembly.js";
import { ocrUnitInput, readOcrInputs, validateSavedOcrUnit } from "./ocr-inputs.js";
import { sourceIndexes } from "./source-selection.js";
import { cropVisuals } from "./visual-crops.js";

/** Revalidate immutable page identities and resource associations before final publication. */
export class OcrAssembler {
  constructor(readonly storage: AiStorage) {}
  async assemble(context: DocumentStageContext): Promise<DocumentStageOutput> {
    const { task } = context, source = readOcrInputs(this.storage, context), { recognized, pageRefs } = source;
    const { sha256, sourceType } = task.input.document;
    return assembleStoredUnits(this.storage, context, {
      kind: "ocr", manifest: source.manifest,
      indexes: () => sourceIndexes(task, "vision_parse", source.pages.length, recognized.version === 2 ? recognized.inputParts : []),
      input: index => {
        const { identity, page } = ocrUnitInput(task, source, index);
        return { identity, validate: payload => validateSavedOcrUnit(payload, page, index) };
      },
      merge: async units => {
        const retained = units.filter(unit => unit.payload);
        const failures: UnitFailure[] = units.filter(unit => !unit.payload).map(unit => ({ stage: "vision_parse", index: unit.index, code: unit.failureCode || "OUTPUT_INVALID", retryable: false }));
        let cropArtifacts: ArtifactReference[] = [];
        const assembled = await assembleOcrUnits(retained, source.pages, {
          originalText: source.original, pageRefs, sourceType, splitSource: Boolean(recognized.inputParts.length), visualTotal: units.length, failures,
          warnings: recognized.warnings, truncated: recognized.truncated, answerSheet: task.input.documentRole === "answers",
          deduplicateQuestions: task.settings.deduplicateQuestions, retryCounts: task.retryCounts,
        }, async visuals => {
          context.execution.guard(false);
          const cropped = await cropVisuals(this.storage, sha256, visuals, recognized.version === 2 ? new Map(pageRefs.map((reference, index) => [index, reference])) : new Map(), sourceType, context.signal);
          cropArtifacts = cropped.visuals.flatMap(visual => visual.imageRef?.objectKey.startsWith(`practiq-agent/artifacts/${sha256}/crop-`) ? [visual.imageRef] : []);
          return cropped;
        });
        return { ...assembled, cropArtifacts };
      },
    });
  }
}
