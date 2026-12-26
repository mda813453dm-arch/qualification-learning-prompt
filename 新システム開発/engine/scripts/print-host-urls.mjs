#!/usr/bin/env node
// Claude 用（/claude）と文章だけの入口（/ai）の接続URLを、手元の画面だけに出す。記名：Duet（2026-12-26）
// 使い方：API_TOKEN を環境変数で渡し、node scripts/print-host-urls.mjs https://<サービスのURL>
// URLは鍵そのもの。チャットの公開部分・リポジトリ・GitHub Actions の記録に貼らない。
import { hostKey } from '../src/app.js';

if (process.env.CI || process.env.GITHUB_ACTIONS) { console.error('記録が残る場所では実行しません。手元の端末か Cloud Shell で実行してください。'); process.exit(1); }
const base = process.argv[2] ?? '';
if (!process.env.API_TOKEN || !/^https:\/\/[^/\s]+\/?$/.test(base)) { console.error('使い方：API_TOKEN=… node scripts/print-host-urls.mjs https://<サービスのURL>'); process.exit(1); }
for (const [kind, label] of [['claude', 'Claude（画面つき）'], ['ai', '画面が出ないAI（文章だけ）']])
  console.log(`${label}\n${base.replace(/\/$/, '')}/${kind}/${hostKey(process.env.API_TOKEN, kind)}\n`);
