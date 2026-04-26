export const PARAGRAPH_BREAK_TOKEN = "<<PARAGRAPH_BREAK>>";
export const LINE_BREAK_TOKEN = "<<LINE_BREAK>>";

const SENTENCE_BOUNDARY = /[.!?。！？；;，,\s]/;

export function normalizeLineEndings(text) {
  return String(text || "").replace(/\r\n?/g, "\n");
}

export function replaceParagraphBreaks(text) {
  return normalizeLineEndings(text)
    .replace(/\n{2,}/g, PARAGRAPH_BREAK_TOKEN)
    .replace(/\n/g, LINE_BREAK_TOKEN);
}

export function restoreParagraphBreaks(text) {
  return normalizeLineEndings(text)
    .replaceAll(PARAGRAPH_BREAK_TOKEN, "\n\n")
    .replaceAll(LINE_BREAK_TOKEN, "\n");
}

export function splitTextByParagraphs(text) {
  const normalized = normalizeLineEndings(text).trim();
  if (!normalized) {
    return [];
  }

  return normalized
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

function splitLongParagraph(paragraph, chunkSize) {
  if (paragraph.length <= chunkSize) {
    return [paragraph];
  }

  const pieces = [];
  let start = 0;

  while (start < paragraph.length) {
    let end = Math.min(start + chunkSize, paragraph.length);

    if (end < paragraph.length) {
      let boundary = end;
      while (boundary > start + Math.floor(chunkSize * 0.6) && !SENTENCE_BOUNDARY.test(paragraph[boundary])) {
        boundary -= 1;
      }
      if (boundary > start) {
        end = boundary + 1;
      }
    }

    const piece = paragraph.slice(start, end).trim();
    if (piece) {
      pieces.push(piece);
    }
    start = end;
  }

  return pieces;
}

export function mergeChunksBySize(paragraphs, chunkSize) {
  const chunks = [];
  let current = "";

  for (const paragraph of paragraphs) {
    const pieces = splitLongParagraph(paragraph, chunkSize);

    for (const piece of pieces) {
      const candidate = current ? `${current}\n\n${piece}` : piece;
      if (current && candidate.length > chunkSize) {
        chunks.push(current);
        current = piece;
      } else {
        current = candidate;
      }
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

export function buildTextChunks(text, chunkSize) {
  const normalized = normalizeLineEndings(text).trim();
  if (!normalized) {
    return [];
  }

  if (normalized.length <= chunkSize) {
    return [normalized];
  }

  return mergeChunksBySize(splitTextByParagraphs(normalized), chunkSize);
}

export function joinTranslatedChunks(chunks) {
  return chunks.filter(Boolean).join("\n\n");
}
