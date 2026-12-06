import JSZip from "jszip";

const WORD_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PPT_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const EXCEL_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function parseXml(xmlText) {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, "application/xml");
  if (xmlDoc.querySelector("parsererror")) {
    throw new Error("Malformed Office XML document.");
  }
  return xmlDoc;
}

function localName(node) {
  return (node?.localName || node?.nodeName || "").split(":").pop();
}

function directChildren(parent, targetLocal) {
  if (!parent?.childNodes) return [];
  const out = [];
  for (let i = 0; i < parent.childNodes.length; i += 1) {
    const child = parent.childNodes[i];
    if (child.nodeType === 1 && localName(child) === targetLocal) {
      out.push(child);
    }
  }
  return out;
}

function findElementsByLocal(root, targetLocal) {
  const all = root.getElementsByTagName("*");
  const matches = [];
  for (let i = 0; i < all.length; i += 1) {
    if (localName(all[i]) === targetLocal) {
      matches.push(all[i]);
    }
  }
  return matches;
}

function extractParagraphRuns(pNode) {
  const runs = [];
  const children = pNode.childNodes || [];
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (child.nodeType !== 1) continue;
    const tag = localName(child);
    if (tag === "r") {
      const rPr = directChildren(child, "rPr")[0];
      const bold = Boolean(rPr && directChildren(rPr, "b").length > 0);
      const italic = Boolean(rPr && directChildren(rPr, "i").length > 0);
      const textParts = findElementsByLocal(child, "t").map((t) => t.textContent || "");
      const text = textParts.join("");
      if (text) runs.push({ text, bold, italic });
    } else if (tag === "hyperlink") {
      const text = findElementsByLocal(child, "t")
        .map((t) => t.textContent || "")
        .join("");
      if (text) runs.push({ text, bold: false, italic: false });
    }
  }
  return runs;
}

function parseWordParagraph(pNode) {
  const pPr = directChildren(pNode, "pPr")[0];
  let styleId = "";
  let isList = false;
  if (pPr) {
    const pStyle = directChildren(pPr, "pStyle")[0];
    styleId = (
      pStyle?.getAttribute("w:val") ||
      pStyle?.getAttribute("val") ||
      ""
    ).toLowerCase();
    isList = directChildren(pPr, "numPr").length > 0;
  }
  const runs = extractParagraphRuns(pNode);
  const plainText = runs.map((r) => r.text).join("").trim();
  if (!plainText) return null;

  let kind = "paragraph";
  if (styleId.includes("title") || styleId === "heading1" || styleId === "1") {
    kind = "h1";
  } else if (styleId.startsWith("heading") || styleId === "2" || styleId === "3") {
    kind = "h2";
  } else if (isList) {
    kind = "list";
  }
  return { type: kind, runs };
}

export async function parseDocxBytes(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const docFile = zip.file("word/document.xml");
  if (!docFile) {
    throw new Error("Missing word/document.xml inside .docx archive.");
  }
  const xml = parseXml(await docFile.async("string"));
  const body = findElementsByLocal(xml, "body")[0];
  if (!body) return [];

  const blocks = [];
  const children = body.childNodes || [];
  for (let i = 0; i < children.length; i += 1) {
    const node = children[i];
    if (node.nodeType !== 1) continue;
    const tag = localName(node);
    if (tag === "p") {
      const parsed = parseWordParagraph(node);
      if (parsed) blocks.push(parsed);
    } else if (tag === "tbl") {
      const rows = directChildren(node, "tr").map((tr) =>
        directChildren(tr, "tc").map((tc) =>
          findElementsByLocal(tc, "t")
            .map((t) => t.textContent || "")
            .join("")
            .trim()
        )
      );
      if (rows.length > 0) {
        blocks.push({ type: "table", rows });
      }
    }
  }
  return blocks;
}

function extractSlideLines(xmlDoc) {
  const paragraphs = findElementsByLocal(xmlDoc, "p");
  const lines = [];
  for (let i = 0; i < paragraphs.length; i += 1) {
    const text = findElementsByLocal(paragraphs[i], "t")
      .map((t) => t.textContent || "")
      .join("")
      .trim();
    if (text && (lines.length === 0 || lines[lines.length - 1] !== text)) {
      lines.push(text);
    }
  }
  return lines;
}

export async function parsePptxBytes(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const slideEntries = Object.keys(zip.files)
    .map((name) => {
      const m = name.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return m ? { name, index: Number(m[1]) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.index - b.index);

  if (slideEntries.length === 0) {
    throw new Error("No slides found inside .pptx archive.");
  }

  const slides = [];
  for (const entry of slideEntries) {
    const xml = parseXml(await zip.file(entry.name).async("string"));
    const lines = extractSlideLines(xml);
    const noteFile = zip.file(`ppt/notesSlides/notesSlide${entry.index}.xml`);
    let notes = [];
    if (noteFile) {
      try {
        const noteXml = parseXml(await noteFile.async("string"));
        notes = extractSlideLines(noteXml).filter((ln) => !/^\d+$/.test(ln));
      } catch {
        notes = [];
      }
    }
    slides.push({
      slideNumber: entry.index,
      title: lines[0] || `Slide ${entry.index}`,
      bullets: lines.slice(1),
      notes,
    });
  }
  return slides;
}

function colLettersToIndex(ref) {
  const letters = (ref || "").replace(/\d+/g, "").toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

export async function parseXlsxBytes(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const sharedStrings = [];
  const sharedFile = zip.file("xl/sharedStrings.xml");
  if (sharedFile) {
    const ssXml = parseXml(await sharedFile.async("string"));
    const siNodes = findElementsByLocal(ssXml, "si");
    for (const si of siNodes) {
      sharedStrings.push(
        findElementsByLocal(si, "t")
          .map((t) => t.textContent || "")
          .join("")
      );
    }
  }

  const sheetNames = [];
  const workbookFile = zip.file("xl/workbook.xml");
  if (workbookFile) {
    const wbXml = parseXml(await workbookFile.async("string"));
    for (const sh of findElementsByLocal(wbXml, "sheet")) {
      sheetNames.push(sh.getAttribute("name") || `Sheet ${sheetNames.length + 1}`);
    }
  }

  const sheetFiles = Object.keys(zip.files)
    .map((name) => {
      const m = name.match(/^xl\/worksheets\/sheet(\d+)\.xml$/i);
      return m ? { name, index: Number(m[1]) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.index - b.index);

  if (sheetFiles.length === 0) {
    throw new Error("No worksheets found inside .xlsx archive.");
  }

  const sheets = [];
  for (let i = 0; i < sheetFiles.length; i += 1) {
    const entry = sheetFiles[i];
    const xml = parseXml(await zip.file(entry.name).async("string"));
    const rowNodes = findElementsByLocal(xml, "row").slice(0, 250);
    let maxCols = 0;
    const rawRows = rowNodes.map((rowNode) => {
      const cells = findElementsByLocal(rowNode, "c");
      const rowArr = [];
      for (const cell of cells) {
        const ref = cell.getAttribute("r") || "";
        const colIdx = ref ? Math.min(35, colLettersToIndex(ref)) : rowArr.length;
        const cellType = cell.getAttribute("t") || "";
        let value = "";
        if (cellType === "inlineStr") {
          value = findElementsByLocal(cell, "t")
            .map((t) => t.textContent || "")
            .join("");
        } else {
          const vNode = directChildren(cell, "v")[0];
          const rawVal = vNode?.textContent || "";
          if (cellType === "s") {
            value = sharedStrings[Number(rawVal)] ?? rawVal;
          } else if (cellType === "b") {
            value = rawVal === "1" ? "TRUE" : "FALSE";
          } else {
            value = rawVal;
          }
        }
        rowArr[colIdx] = value;
        if (colIdx + 1 > maxCols) maxCols = colIdx + 1;
      }
      return rowArr;
    });

    const normalizedRows = rawRows.map((r) => {
      const out = [];
      for (let c = 0; c < maxCols; c += 1) {
        out.push(r[c] ?? "");
      }
      return out;
    });

    sheets.push({
      name: sheetNames[i] || `Sheet ${entry.index}`,
      rows: normalizedRows,
    });
  }
  return sheets;
}

export function isOfficeDocumentMime(mimeType) {
  return mimeType === WORD_MIME || mimeType === PPT_MIME || mimeType === EXCEL_MIME;
}

export const OFFICE_MIMES = {
  WORD_MIME,
  PPT_MIME,
  EXCEL_MIME,
};
