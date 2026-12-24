// Share codes for tests, written as the apps write them.
export const KEYS = ['q', null, 'o͘', ...Array.from('wertyuiopasdfghjklzxcvbnm,')];
export const LAYOUT = Object.freeze({ name: '測試', base: 'qwerty', script: 'poj', keys: KEYS, functionKeys: ['shift', 'backspace', 'numeric', 'space', 'emoji', 'translate', 'return'], hasEmojiKey: true, callouts: { a: ['á', 'à'] }, isUniversal: false });

export const shareCode = (layout) => `taigi-layout:v1.${Buffer.from(JSON.stringify(layout)).toString('base64url')}`;

// A first submission as taigikeyboard's build_index.py writes it.
export const recordOf = (changes = {}) => {
  const layout = changes.layout ?? LAYOUT;
  return { number: 1494, title: '我 ê 齒盤', description: ['說明', '第二段'], appName: layout.name, contributor: 'octocat', contributorId: 583231, submitted: '2026-12-24', code: shareCode(layout), layout, ...changes };
};

// What the form sends for layout `n`, unlike any other.
export const formOf = (n, changes = {}) => ({ name: `layout ${n}`, description: 'd', code: shareCode({ ...LAYOUT, name: `n${n}` }), ...changes });
