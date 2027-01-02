/**
 * 把数据存成文件，或者从文件读回来。都在这台电脑上，不经过网络。
 */
import { abilities as pageAbilities, describeAbilities } from '../../core/pages/abilities.js';
import { describeReports, REPORTS_KEY } from '../../core/pages/index.js';
import { BACKUP_FORMAT, readBackup } from '../../core/backup.js';
import { h } from '../dom.js';
import { filePicker } from './parts.js';

const { version } = chrome.runtime.getManifest();

/** 鼠标移过来或者用键盘选中时就开始准备内容，点下去时已经好了。 */
function link(label, focusKey, fileName, read) {
  const isReady = () => element.href.startsWith('blob:');
  const prepare = async () => {
    const content = JSON.stringify(await read(), null, 1);
    URL.revokeObjectURL(element.href);
    element.href = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  };
  const onclick = async (event) => {
    if (isReady()) return;
    event.preventDefault();
    await prepare();
    element.textContent = '准备好了，再点一次';
  };
  const element = h('a', { className: 'button', download: fileName, href: '#', dataset: { focusKey }, onpointerenter: prepare, onfocus: prepare, onclick }, label);
  return element;
}

export const diagnosticsLink = () =>
  link('下载诊断文件', 'diagnostics', 'gbf-omen-advisor-log.json', async () => {
    const { log = [], view = null } = await chrome.storage.session.get(['log', 'view']);
    const { [REPORTS_KEY]: reports, abilities, probe } = await chrome.storage.local.get({ [REPORTS_KEY]: {}, abilities: pageAbilities.initial, probe: null });
    return { version, view, pages: describeReports(reports), abilities: describeAbilities(abilities), push: probe, events: log.map((line) => JSON.parse(line)) };
  });

export const backupLink = () =>
  link('备份全部资料', 'backup', 'gbf-omen-advisor-backup.json', async () => {
    // 推送的格式只有诊断时有用，换电脑不用带走。
    const { probe, ...data } = await chrome.storage.local.get(null);
    return { format: BACKUP_FORMAT, version, data };
  });

/** @param {(message: string) => void} report */
export const restorePicker = (send, report) =>
  filePicker('从备份恢复', 'restore', '.json,application/json', (text) => {
    const data = readBackup(text);
    if (!data) return report('这个文件不是备份文件，什么都没有改。');
    send({ type: 'restore', data });
    report('已经用备份里的资料换掉现在的。');
  });
