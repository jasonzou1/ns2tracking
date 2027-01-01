/**
 * 给一件东西指定图片：从导入的图片里挑，或者用自己的图片文件。
 */
import { faceKey, IMAGE_KINDS } from '../../core/practice/faces.js';
import { h } from '../../panel/dom.js';
import { button, controls, detail, pager } from '../../panel/pages/parts.js';

const PER_PAGE = 48;

/** @param {keyof typeof IMAGE_KINDS} kind @param {string} id */
export function imagePicker(app, ui, kind, id) {
  const key = faceKey(kind, id);
  const { faces } = app.settings;
  const set = (picture) =>
    ui.change(() => {
      if (picture) faces[key] = picture;
      else delete faces[key];
    });
  const keys = [...app.pictures.index.list(IMAGE_KINDS[kind]), ...(kind === 'characters' ? app.pictures.index.list('leader') : [])];
  const holder = h('div', { className: 'images' });
  const show = (page) =>
    holder.replaceChildren(
      ...[
        keys.length === 0 && detail('还没有导入游戏的图片，到「素材和资料」里导入。'),
        h('div', { className: 'pictures' }, keys.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map((picture) => h('button', { type: 'button', title: picture, ariaPressed: String(faces[key] === picture), onclick: () => set(picture) }, app.pictures.show(picture, h('img', { alt: picture }))))),
        pager({ page, pages: Math.ceil(keys.length / PER_PAGE) }, show),
      ].filter(Boolean),
    );
  show(0);
  const problem = h('p', { className: 'note', role: 'status' });
  const input = h('input', {
    type: 'file',
    accept: 'image/*',
    onchange: async () => {
      const [file] = input.files;
      const picture = file && (await app.pictures.addOwn(file));
      if (picture) set(picture);
      else problem.textContent = '这个文件不是图片。';
    },
  });
  return h('div', {}, controls(h('label', { className: 'button file' }, '用自己的图片文件', input), faces[key] && button('恢复自动', 'image-auto', () => set(null))), problem, holder);
}
