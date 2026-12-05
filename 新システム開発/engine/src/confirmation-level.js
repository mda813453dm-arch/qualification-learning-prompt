// 通常のAI作成確認問題専用。公式実践・固定教材・必須補強の選択や採点には使わない。
const eligible = new Set(['confident_correct', 'guess_correct', 'wrong', 'recall_failure']);
const rankNames = ['基礎', '標準', '応用'];
const rankTasks = [
  '基本事項1つを、必要な前提がそろった短い場面に適用する',
  '標準的な事例や計算で、基本ルール1つの適用と典型的な誤りの見分けを問う',
  '実際の試験範囲内で、関連する基本ルール2つの組合せ、例外1つ、または追加の計算1段階を問う',
];

export function confirmationLevel(history, check) {
  const recent = Object.values(history ?? {})
    .filter(row => row?.fieldId === check.fieldId && eligible.has(row.result))
    .sort((a, b) => (Number(b.gradedAt) || 0) - (Number(a.gradedAt) || 0))
    .slice(0, 5);
  const confident = recent.filter(row => row.result === 'confident_correct').length;
  // 少数回答・当てずっぽうでは習熟とみなさない。第3問が難しくなりすぎないようにする。
  const base = recent.length < 3 ? 0 : confident / recent.length >= 0.8 ? 2 : confident / recent.length >= 0.5 ? 1 : 0;
  const stretch = check.count === 2;
  const supported = stretch && (check.correct ?? 0) === 0;
  const rank = stretch ? supported ? Math.min(base + 1, 1) : Math.min(base + 1, 2) : base;
  const task = !stretch ? rankTasks[rank] : supported
    ? '基本を使い、判断条件または計算手順を1つだけ追加する。最初の手がかりになる条件を問題文に明記するが、正答は示さない'
    : base === 2
      ? '応用の範囲を超えず、相当問題より判断条件または計算手順を1つだけ増やす'
      : rankTasks[rank] + '。相当問題より増やす判断条件または計算手順は1つだけ';
  return {
    target: stretch ? 'stretch' : 'match',
    readiness: recent.length < 3 ? 'limitedEvidence' : 'estimated',
    level: rankNames[rank],
    task,
  };
}
