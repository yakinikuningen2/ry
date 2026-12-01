import { characters } from './generator.js';

const WIDTH = 1200;
const PADDING = 64;
const FONT = '"Noto Sans JP", "Yu Gothic", "Hiragino Kaku Gothic ProN", Meiryo, sans-serif';
const ink = '#181818';
const muted = '#666666';

// Bounded wrapping keeps the image within browser canvas limits, even when the
// input itself is unrestricted. Ellipses in the image never alter the result.
export function wrapImageText(context, text, maxWidth, maxLines = Infinity) {
  const lines = [];
  let line = '';
  for (const char of characters(String(text))) {
    if (line && context.measureText(line + char).width > maxWidth) {
      lines.push(line);
      if (lines.length === maxLines) {
        let last = characters(lines.at(-1));
        while (last.length && context.measureText(last.join('') + '…').width > maxWidth) last.pop();
        lines[lines.length - 1] = last.join('') + '…';
        return lines;
      }
      line = char;
    } else line += char;
  }
  if (line) lines.push(line);
  return lines;
}

export function drawResultImage(canvas, entry, pageUrl) {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is unavailable');
  const availableWidth = WIDTH - PADDING * 2;
  context.font = `24px ${FONT}`;
  const original = wrapImageText(context, `「${entry.word}」`, availableWidth, 3);
  const fontSize = entry.after <= 8 ? 128 : entry.after <= 24 ? 96 : entry.after <= 70 ? 72 : entry.after <= 180 ? 52 : 36;
  const lineHeight = Math.ceil(fontSize * 1.35);
  context.font = `800 ${fontSize}px ${FONT}`;
  const result = wrapImageText(context, entry.result, availableWidth, Math.floor(7000 / lineHeight));
  const originalY = 144;
  const prefixY = originalY + original.length * 34 + 18;
  const resultY = prefixY + 42;
  const suffixY = resultY + result.length * lineHeight + 12;
  canvas.width = WIDTH;
  canvas.height = Math.max(630, suffixY + 220);
  // Setting dimensions resets every canvas state, so set fonts again below.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.textBaseline = 'top';
  context.textAlign = 'left';
  context.fillStyle = ink;
  context.font = `800 30px ${FONT}`;
  context.fillText('勝手に略すな。', PADDING, 42);
  context.fillStyle = '#dedede';
  context.fillRect(PADDING, 98, availableWidth, 1);

  context.textAlign = 'center';
  context.fillStyle = muted;
  context.font = `24px ${FONT}`;
  original.forEach((line, index) => context.fillText(line, WIDTH / 2, originalY + index * 34));
  context.font = `22px ${FONT}`;
  context.fillText('今日からこれは', WIDTH / 2, prefixY);
  context.fillStyle = ink;
  context.font = `800 ${fontSize}px ${FONT}`;
  result.forEach((line, index) => context.fillText(line, WIDTH / 2, resultY + index * lineHeight));
  context.font = `24px ${FONT}`;
  context.fillStyle = muted;
  context.fillText('と呼んでください。', WIDTH / 2, suffixY);
  const statsY = Math.max(suffixY + 62, canvas.height - 150);
  context.font = `22px ${FONT}`;
  context.fillText(`省略前 ${entry.before}文字   /   省略後 ${entry.after}文字   /   省略率 ${entry.reduction}%`, WIDTH / 2, statsY);

  const url = new URL(pageUrl);
  url.search = ''; url.hash = '';
  context.textAlign = 'left';
  context.font = `18px ${FONT}`;
  const footer = wrapImageText(context, url.href, availableWidth - 260, 1);
  context.fillText(footer[0] || '', PADDING, canvas.height - 58);
  context.textAlign = 'right';
  context.fillStyle = ink;
  context.font = `700 22px ${FONT}`;
  context.fillText('#勝手に略すな', WIDTH - PADDING, canvas.height - 60);
  return canvas;
}

export async function createResultImage(entry, pageUrl) {
  if (document.fonts?.ready) await document.fonts.ready;
  const canvas = drawResultImage(document.createElement('canvas'), entry, pageUrl);
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG creation failed')), 'image/png');
  });
}

export function downloadResultImage(blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'katteni-ryakusuna.png';
  document.body.append(link);
  try { link.click(); }
  finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function copyResultImage(entry, pageUrl) {
  const pendingImage = createResultImage(entry, pageUrl);
  if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
    try {
      // Start write during the click gesture. In particular, WebKit needs the
      // async PNG work inside ClipboardItem's promise rather than before write.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pendingImage })]);
      return 'copied';
    } catch { /* Offer the same PNG as a download when image copying fails. */ }
  }
  downloadResultImage(await pendingImage);
  return 'downloaded';
}
