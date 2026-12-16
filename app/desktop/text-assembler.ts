import type { AiStorage } from "./ai-storage.js";
import { assembleStoredUnits } from "./assembly-stage.js";
import type { DocumentStageContext } from "./document-runtime.js";
import type { DocumentStageOutput } from "./document-tasks.js";
import { OcrAssembler } from "./ocr-assembler.js";
import { validateSourceFields } from "./source-fields.js";
import { sourceIndexes } from "./source-selection.js";
import { assembleTextUnits } from "./text-assembly.js";
import { readRecognizedText, readTextInputs, textUnitInput } from "./text-inputs.js";

export class TextAssembler {
  constructor(readonly storage: AiStorage) {}
  async assemble(context: DocumentStageContext): Promise<DocumentStageOutput> {
    if (readRecognizedText(this.storage, context).recognized.textRef === null) return new OcrAssembler(this.storage).assemble(context);
    const { task } = context, { recognized, chunks, chunkManifest, sourceText } = readTextInputs(this.storage, context);
    return assembleStoredUnits(this.storage, context, {
      kind: "text", manifest: chunkManifest,
      indexes: () => sourceIndexes(task, "document_parse", chunks.chunkRefs.length),
      input: index => {
        const { identity, scope } = textUnitInput(this.storage, task, chunks, index);
        return { identity, validate(payload) { if (payload) payload.parsed = validateSourceFields(payload.parsed, scope); } };
      },
      merge: units => assembleTextUnits(units, sourceText, chunks.spans, {
        headers: chunks.headers, warnings: recognized.warnings, truncated: recognized.truncated, answerSheet: task.input.documentRole === "answers",
        deduplicateQuestions: task.settings.deduplicateQuestions, retryCounts: task.retryCounts, sourceType: task.input.document.sourceType,
      }),
    });
  }
}
