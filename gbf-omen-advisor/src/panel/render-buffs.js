/**
 * 增益技能：现在按值不值，见 buff-advice.js。
 */
import { card, h } from './dom.js';
import { gameImage, gameImages, skillIcon } from './game-image.js';

const VERDICTS = { planned: '方案里有', press: '推荐', partial: '部分溢出', unsure: '说不准', wait: '先留着', wasted: '溢出' };

const LIMITS = '看的是身上有没有、还剩几回合、槽满没满。每个增益加多少、同类的叠不叠，游戏里没写。';

function renderOffer({ type, name, actor, picture, iconType, slot, verdict, lines, rest, tags }, face) {
  return h(
    'li',
    { className: 'offer' },
    type === 'skill' ? skillIcon({ name, picture, iconType, slot }) : (gameImage(picture, name, { className: 'symbol' }) ?? h('span', { className: 'skill-icon', ariaHidden: 'true' }, '召')),
    h('p', { className: 'offer-name' }, h('strong', {}, name), h('span', { className: 'named' }, face, h('span', {}, actor))),
    h('span', { className: 'call', dataset: { verdict } }, VERDICTS[verdict]),
    h(
      'ul',
      {},
      tags.map((tag) => h('li', { dataset: { worth: 'wait' } }, tag)),
      lines.map(({ label, worth, text }) => h('li', { dataset: { worth } }, h('b', {}, label), text && `：${text}`)),
      rest && h('li', { dataset: { worth: 'rest' } }, `另外还有${rest}`),
    ),
  );
}

/** @param {{buffs?: import('../core/buff-advice.js').BuffAdvice[], blindness?: string}} view 上个版本存下的画面里没有这两样 */
export function renderBuffs({ buffs = [], blindness = '' }) {
  if (buffs.length === 0 && !blindness) return null;
  const faces = gameImages(buffs.map(({ actor, face }) => ({ name: actor, picture: face ?? null })));
  return card(
    'offers',
    h('h2', {}, '增益技能'),
    blindness && h('p', { className: 'warn' }, blindness),
    h('ul', {}, buffs.map((buff, i) => renderOffer(buff, buff.type === 'skill' ? faces[i] : null))),
    buffs.length > 0 && h('p', { className: 'note' }, LIMITS),
  );
}
