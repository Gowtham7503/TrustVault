export function truncateDisplayName(value, maxLen = 32) {
  const str = String(value || "");
  if (str.length <= maxLen) return str;
  return `${str.slice(0, maxLen).trimEnd()}...`;
}

export function formatBytes(bytes = 0) {
  const num = Number(bytes || 0);
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  if (num < 1024 * 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(2)} MB`;
  return `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function getFileExtension(filename = "") {
  const clean = String(filename || "").trim();
  const lastDot = clean.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === clean.length - 1) return "None";
  return clean.slice(lastDot).toLowerCase();
}

const FRIENDLY_TYPES = {
  "application/pdf": "PDF Document",
  "application/json": "JSON Data",
  "text/plain": "Plain Text",
  "text/markdown": "Markdown Document",
  "text/csv": "CSV Spreadsheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word Document (DOCX)",
  "application/msword": "Word Document (DOC)",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PowerPoint Presentation (PPTX)",
  "application/vnd.ms-powerpoint": "PowerPoint Presentation (PPT)",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel Spreadsheet (XLSX)",
  "application/vnd.ms-excel": "Excel Spreadsheet (XLS)",
  "application/zip": "ZIP Archive",
};

export function describeFileType(mimeType = "", filename = "") {
  const cleanMime = String(mimeType || "").split(";")[0].trim().toLowerCase();
  if (FRIENDLY_TYPES[cleanMime]) return FRIENDLY_TYPES[cleanMime];
  if (cleanMime.startsWith("image/")) {
    return `${cleanMime.slice(6).toUpperCase()} Image`;
  }
  if (cleanMime.startsWith("video/")) {
    return `${cleanMime.slice(6).toUpperCase()} Video`;
  }
  if (cleanMime.startsWith("audio/")) {
    return `${cleanMime.slice(6).toUpperCase()} Audio`;
  }
  const ext = getFileExtension(filename);
  if (ext !== "None") {
    return `${ext.slice(1).toUpperCase()} File`;
  }
  return "Binary File";
}
