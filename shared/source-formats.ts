export const SOURCE_FORMATS = {
  pdf: { sourceType: "pdf", mediaType: "application/pdf" },
  txt: { sourceType: "text", mediaType: "text/plain" },
  md: { sourceType: "markdown", mediaType: "text/markdown" },
  png: { sourceType: "image", mediaType: "image/png" },
  jpg: { sourceType: "image", mediaType: "image/jpeg" },
  jpeg: { sourceType: "image", mediaType: "image/jpeg" },
  doc: { sourceType: "doc", mediaType: "application/msword" },
  docx: { sourceType: "docx", mediaType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  ppt: { sourceType: "ppt", mediaType: "application/vnd.ms-powerpoint" },
  pptx: { sourceType: "pptx", mediaType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
  xls: { sourceType: "xls", mediaType: "application/vnd.ms-excel" },
  xlsx: { sourceType: "xlsx", mediaType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
} as const;

export function formatForExtension(extension: string) {
  return Object.hasOwn(SOURCE_FORMATS, extension) ? SOURCE_FORMATS[extension as keyof typeof SOURCE_FORMATS] : undefined;
}

const OFFICE_SOURCES = ["doc", "docx", "ppt", "pptx", "xls", "xlsx"] as const;
export const officeSource = (type: string): type is typeof OFFICE_SOURCES[number] => OFFICE_SOURCES.some(source => source === type);
