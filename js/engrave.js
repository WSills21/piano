// Engraving settings shared by the app and tools/build.mjs.
const base = { svgAdditionalAttribute: ['staff@n', 'measure@n'], footer: 'none', breaks: 'auto' };

export function layoutOptions(width, height, scale, transpose = 0) {
  return {
    ...base, svgAdditionalAttribute: [...base.svgAdditionalAttribute, 'fing@startid'], scale, header: 'auto', transpose: transpose ? String(transpose) : '',
    pageWidth: Math.round(width * 100 / scale), pageHeight: Math.round(height * 100 / scale),
    pageMarginLeft: 60, pageMarginRight: 60, pageMarginTop: 30, pageMarginBottom: 30,
    adjustPageHeight: false, adjustPageWidth: false, justifyVertically: true,
    spacingSystem: 5, spacingStaff: 9, stemWidth: 0.28, staffLineWidth: 0.17,
  };
}

// The opening measures, used as each piece's picture in the library.
export function incipit(tk, xml) {
  tk.setOptions({
    ...base, breaks: 'none', header: 'none', scale: 34, transpose: '', pageWidth: 3000, pageHeight: 1200,
    pageMarginLeft: 30, pageMarginRight: 20, pageMarginTop: 20, pageMarginBottom: 20,
    adjustPageHeight: true, adjustPageWidth: true, justifyVertically: false, spacingSystem: 4, spacingStaff: 7,
  });
  if (!tk.loadData(xml)) throw new Error('This score could not be read.');
  tk.select({ measureRange: 'start-4' });
  tk.redoLayout();
  return tk.renderToSVG(1);
}
