import * as Y from 'yjs';

/** Строит синтетический Yjs-документ в формате Holst: objects + documents (вложенные Y.XmlText). */
export function makeBoard() {
  const doc = new Y.Doc();
  const objects = doc.getMap('objects');
  const documents = doc.getMap('documents');

  const node = (attrs) => {
    const t = new Y.XmlText();
    for (const [k, v] of Object.entries(attrs)) t.setAttribute(k, v);
    return t;
  };
  /** paragraph с обычным текстом и ссылкой */
  const makeDoc = (id, parts) => {
    const root = new Y.XmlText();
    documents.set(id, root);
    const wrapper = node({ type: 'wrapper', key: 'w' + id });
    root.insertEmbed(0, wrapper);
    const para = node({ type: 'paragraph', key: 'p' + id });
    wrapper.insertEmbed(0, para);
    let pos = 0;
    for (const part of parts) {
      if (part.link) {
        const l = node({ type: 'link', link: part.link, key: 'l' + id + pos });
        para.insertEmbed(pos, l);
        l.insert(0, part.text, part.fmt || {});
        pos += 1;
      } else {
        para.insert(pos, part.text, part.fmt);
        pos += part.text.length;
      }
    }
  };
  const put = (o) => {
    const m = new Y.Map();
    for (const [k, v] of Object.entries(o)) m.set(k, v);
    objects.set(o.id, m);
  };
  const color = (c) => ({ color: c, opacity: 1 });

  doc.transact(() => {
    put({ id: 'root', type: 'frame', labelText: 'Root', position: { x: 0, y: 0 }, width: 5000, height: 4000, fillColor: color(0xffffff), zIndex: 1 });
    put({ id: 'f1', type: 'frame', labelText: 'Первый фрейм', parentId: 'root', position: { x: 100, y: 100 }, width: 1000, height: 800, fillColor: color(0xf0f0ff), zIndex: 2 });
    put({ id: 'f2', type: 'frame', labelText: 'Второй', parentId: 'root', position: { x: 1500, y: 100 }, width: 1000, height: 800, fillColor: color(0xffffff), zIndex: 3 });
    put({ id: 't1', type: 'simple-text', parentId: 'f1', documentId: 'd1', position: { x: 150, y: 150 }, width: 500, textScale: 3, fixedWidth: true, textColor: color(0x111111), fontFamily: 'NotoSans', horizontalAlign: 'left', rotation: 0, zIndex: 4 });
    put({ id: 's1', type: 'shape', shapeType: 'roundedRectangle', parentId: 'f1', documentId: 'd2', position: { x: 150, y: 400 }, width: 600, height: 200, fillColor: color(0xffee99), strokeColor: { color: null, opacity: 0 }, strokeWidth: 2, fontSize: 40, fontFamily: 'OpenSans', textColor: color(0), horizontalAlign: 'center', verticalAlign: 'center', rotation: 0, zIndex: 5 });
    put({ id: 't2', type: 'simple-text', parentId: 'f2', documentId: 'd3', position: { x: 1550, y: 150 }, width: 500, textScale: 2, fixedWidth: false, textColor: color(0), fontFamily: 'NotoSans', horizontalAlign: 'left', rotation: 0, zIndex: 6 });
    put({ id: 'a1', type: 'arrow', arrowType: 'curved', arrowheadStart: 'none', arrowheadEnd: 'miro', start: { objectId: 's1', point: { x: 0, y: 0 }, relativePoint: { x: 1, y: 0.5 } }, end: { objectId: 't2', point: { x: 0, y: 0 }, relativePoint: { x: 0, y: 0.5 } }, midwayControls: [], strokeColor: color(0x333333), strokeWidth: 4, zIndex: 7 });
    put({ id: 'img1', type: 'image', parentId: 'f2', name: 'pic.png', position: { x: 1600, y: 400 }, width: 300, height: 200, rotation: 0, zIndex: 8 });
    makeDoc('d1', [{ text: 'Привет, ' }, { link: 'https://example.com/a?x=1&y=2', text: 'ссылка', fmt: { color: 0x1a56db } }, { text: ' в тексте' }]);
    makeDoc('d2', [{ text: 'Жирный', fmt: { bold: true } }, { text: ' и обычный' }]);
    makeDoc('d3', [{ text: 'Открыть https://plain.example.org/docs/page. Конец' }]);
  });
  return Y.encodeStateAsUpdateV2(doc);
}
