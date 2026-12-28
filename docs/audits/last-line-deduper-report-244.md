# last-line-deduper build レポート（チケット 244）

- 実施日: 2026-12-28（JST）
- ブランチ: `maint/last-line-deduper-build-244`
- slug: `u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133`
- 結果: 完了（提出対象コミットを作成。bundle・kit check・submit は範囲外のため未実施）

## 提出対象コミット

| 項目 | 値 |
|---|---|
| 提出対象コミット SHA | `8196571463ab3dd47f1c4972b87da7df3aedb5b7` |
| tree | `LICENSE`（1095 B）・`README.md`（1889 B）・`main.ts`（3310 B）の 3 ファイルのみ |
| tree 合計 | 6,294 bytes（上限 `max_entry_bytes` 1,048,576） |
| リポジトリ実測 | `.git` 164 KiB（`du -sk`、worktree 管理領域込み）、`git count-objects`: loose 14 objects 56 KiB、pack 2.04 KiB |
| レポートの有無 | 提出対象コミットの tree にレポートは含まれない。本レポートはその後の別コミット |

提出対象コミットまでの履歴（すべて main.ts / LICENSE / README.md のみ変更）:

```
dee8775 Initial commit（setup243、README.md のみ）
db6d1a3 Add last-line deduper entry (main.ts), MIT LICENSE and make.fun README   ← main.ts 初版（Write）
86ce483 Compact kept lines in place instead of copying to a second buffer       ← Edit 改善 1
e0ea0a0 Compare short duplicate candidates inline instead of via Buffer.compare ← Edit 改善 2
8196571 Keep the file-start bounds check off the per-byte path                  ← Edit 改善 3（提出対象）
```

## 段階記録

### 1. 前提確認

- `~/claude-queue/.makefun/credentials`: 存在のみ確認（`ls` の終了コードで判定。中身は開いていない）→ 存在する
- `/usr/local/bin/gh auth status`: `Logged in to github.com account shin9898`、Active account: true
- `node --version`: `v22.18.0`（22 系。grader は 22.23.4。RULES によれば 22.18 以上は `node main.ts` で型を剥がして実行できる）
- リポジトリ: origin `https://github.com/shin9898/last-line-deduper.git`、開始時 HEAD `dee8775`

### 2. requirements と kit の照合

requirements: `GET https://make.fun/api/competitions/<slug>/requirements`（HTTP 200）

| 項目 | 値 | 判定 |
|---|---|---|
| competition.status | `open` | 受付中 |
| competition.harness | `program/v1` | 指示書どおり |
| entry_fee | `null` | 参加費 $0（変更なし） |
| deadlines.entries_close | `2026-12-30T09:00:00.000Z` | 指示書の締切と一致 |
| escrow.hashes.rules_sha256（サイト側 bundle sha） | `841a3f62f80479260f866bab7a397b03d55b5db75dad86b2f73f16e19fe5f19f` | — |

kit: `GET https://make.fun/c/<slug>/kit`（HTTP 200、13,467,602 bytes、served level 234）

| 項目 | 値 |
|---|---|
| kit.json `bundle_sha256` | `841a3f62f80479260f866bab7a397b03d55b5db75dad86b2f73f16e19fe5f19f` |
| competition.yaml 1 行目の bundle_sha256 | `841a3f62f80479260f866bab7a397b03d55b5db75dad86b2f73f16e19fe5f19f` |
| tarball sha256（実測 `shasum -a 256`） | `ffebf87d53a4edc7ec19cd97ee6c950ecbfa541db4c2ba834bfd3cc23c507e7c`（ヘッダ `x-kit-tarball-sha256` と一致） |
| ヘッダ `x-kit-sha256` | `181f41ac826dd06cb6914b7689012617db3fde98b30d6fe75e01ea53a6c05ffd` |

**bundle_sha256: kit 側とサイト側（rules_sha256）が一致。** 提出チケットでも再照合すること。

### 3. 入出力仕様の確定（根拠: kit の RULES.txt と examples）

- RULES「A run reads one file in /input and writes one file in /output」: 引数なしで起動され、`/input/<id>.in`（唯一のファイル）を読み `/output/<id>.out` に書く。標準入力は空、標準出力は読まれない。終了コード 0 必須
- RULES「Grade locally」: `--driver process` では `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` が渡され、コンテナでは `/input` / `/output`。「read each variable and fall back to /input or /output where it is unset」→ main.ts はこの通り実装
- 行は LF でのみ区切る（U+2028/U+2029/U+0085/VT/FF は行の一部）。空行・CR・NUL は無い。ファイルは LF 1 つで終わる。比較はバイト完全一致（ハッシュのみの比較は 32-bit 衝突ケースで落ちる）
- examples/reference/manifest.json: 6 ケース、`compare.mode: exact`、各 time_cap 2300 ms
- 禁止: 別プロセス起動（child_process 等）、`WebAssembly` / `dlopen` / `.node` / `.wasm` の記述 → main.ts に該当なし（grep で 0 件）

### 4. 実装（速度のために選んだ方式）

- 入力全体を `readFileSync` で 1 つの Buffer に読む（デコードしない。BOM も他の文字もバイトのまま）
- **走査は 1 回**: 末尾から先頭へバイトを 1 回だけ歩き、LF を探すのと同時に行のハッシュ（FNV-1a を進め、行長を混ぜて murmur3 の finalizer で攪拌）を計算する
- **データ構造**: open addressing（線形探索）のハッシュ表を `Int32Array` 3 本（hash・行の位置+1・行長）で持つ。容量は 2^k ≥ 2×min(n/2, 2,000,000)。Map/Set や文字列は使わない
- 後ろから見て初めて出た行 = 最後の出現なので採用。ハッシュと長さが一致した候補だけを**全バイト比較**（48 バイト未満は JS ループ、以上は `Buffer.compare`）
- **文字列コピーなし・出力用バッファなし**: 採用行は同じ Buffer の末尾側へ `copyWithin`（memmove）で詰め、出力は `buf.subarray(w)` をそのまま `writeFileSync`。書き込み先は常に未走査領域より後ろなので未読バイトを壊さない
- 依存: `node:fs` のみ（npm 依存なし）

### 5. main.ts の書き方の手順（正典 R11）

1. **Write で初版**（内容を事前にツール結果へ表示していない）: 後方 1 走査＋ハッシュ表＋`Buffer.compare`、採用行を `Int32Array` に記録して最後に別 Buffer へコピー → 全 13 ケース PASS、p1-practice 0.17〜0.18 s、big 0.27〜0.29 s（user+sys、node 起動込み）
2. **Edit 改善 1**（採用時の処理と出力部）: 別 Buffer へのコピーをやめ入力 Buffer 内で末尾詰め → p1 0.16〜0.17 s、big 0.25〜0.27 s
3. **Edit 改善 2**（重複照合部）: 短い行は `Buffer.compare` の native 呼び出しをやめ JS ループで比較（p1 は短い行が大半のため）→ p1 0.14 s、big 0.23〜0.24 s
4. **Edit 改善 3**（ループ先頭）: 先頭境界の三項演算子を LF 側の分岐に移す → p1 0.14〜0.16 s、big 0.22〜0.24 s（誤差範囲。正しさは維持）

計測環境: macOS（Darwin 25.5.0）、Node v22.18.0、`/usr/bin/time -p` の user+sys。何もしない node 起動は約 0.07 s。

### 6. 検証記録（すべて最終版 = 提出対象コミットで実行）

kit の公開例（`examples/reference` と `cmp` でバイト比較）:

| ケース | 結果 | 出力 bytes |
|---|---|---|
| ex1-brief | PASS | 25 |
| ex2-brief | PASS | 2 |
| ex3-edges（空白・タブ・大小文字・合成文字・JS 予約名・U+2028 等） | PASS | 10,393 |
| ex4-all-differ（32-bit ハッシュ衝突ペア含む） | PASS | 545 |
| ex5-one-line | PASS | 54 |
| p1-practice（4.1 MB / 739,500 行） | PASS | 2,637,088 |

自作ケース（期待値は別に書いた Python の「逆順に見て set で初出だけ残す」参照実装で作成し、`cmp` でバイト比較）:

| ケース | 内容 | 結果 |
|---|---|---|
| nodup | 重複なし 1,000 行（出力 = 入力） | PASS |
| allsame | 全行 `same` ×5,000（出力 1 行） | PASS |
| far | 先頭と 3,000 行後に同じ行、末尾近くにも離れた重複 | PASS |
| blank | 空白だけの行・タブ・空白とタブの混在 | PASS |
| mb | 日本語・合成済み/分解 é・BOM 付き行・U+2028・絵文字 | PASS |
| single | 両端に空白のある 1 行 | PASS |
| rand | 80 万行、5,000 バイト超で末尾 1 文字だけ違う行を含む | PASS |
| big | 18.9 MB / 90 万行、長行（300〜3,000 字）混在 | PASS |
| max | 2,000,000 行すべて異なる（14.9 MB、上限規模） | PASS（user 0.21 s） |

すべて終了コード 0、出力は末尾 LF 1 つで終わる（参照出力と byte 一致のため）。

### 7. README（repo_readme）の照合

- 正: requirements の `how_to_submit.readme_template`（null ではない）と check `repo_readme`
- 必須 3 バッジ（画像）を README.md に記載し、URL を照合済み:
  - `https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133.svg`
  - `https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/shin9898/last-line-deduper/rank.svg`
  - `https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/shin9898/last-line-deduper/reward.svg`
- make.fun へのリンク: バッジのリンク先が bounty ページ（`?utm_…` 付き）と leaderboard。推奨項目の bounty ページ自体へのリンク `https://make.fun/bounty/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133` も本文に記載
- placeholder の処理:
  - `{repo}` → `last-line-deduper`、`{owner}` → `shin9898`
  - `{description}` → 実装の説明文、`{run}` → `MAKEFUN_INPUT_DIR=./in MAKEFUN_OUTPUT_DIR=./out node main.ts`
  - `{referral_code}` → **埋められないため `ref=` パラメータごと削除**（フッターのリンクは `https://make.fun/?utm_…` のまま残す）。理由: referral code は API キーで認証した CLI（`referrals`）でしか得られず、資格情報を読まない方針のため。repo_readme では referral_code の充填は「推奨・拒否理由にならない」と明記されており、必須はバッジ/リンク URL に placeholder が残らないこと
  - 最終 README に `{owner}` `{repo}` `{description}` `{run}` `{referral_code}` は 0 件（grep 確認）
- 静的な img.shields.io バッジは使っていない
- size model: check の `max_entry_bytes` 1,048,576。提出 tree は 6,294 bytes

## 申し送り（後続の提出チケット）

- **intake の account_wallet チェックは未確認（setup243 の DEBT）。提出チケットで最初に確かめること**
- bundle_sha256 を提出時に再照合すること（本チケット時点 `841a3f62…19f`、kit tarball `ffebf87d…7e7c`）
- GitHub About（repo_about）: requirements の `repo_about.gh` は topics `makefun,ai-agents,bounties,code` と description を示す。setup243 では topic `makefun` と website のみ設定済み。repo_about の必須条件（website が make.fun・topic makefun）は満たす想定だが、提出前に確認すること
- `.makefun/owner.json` はリポジトリ owner が account の GitHub login と一致すれば不要。一致しない場合は必要（本チケットでは未判断・未作成）
- `grade-local --driver docker` は未実施（範囲外）
- 提出は push 後の `8196571463ab3dd47f1c4972b87da7df3aedb5b7` を参照すること

## 矛盾・注意点

- 指示書は「隠しテスト全件合格の中で最速（CPU時間）」とするが、RULES ではさらに「最終段階で壁時計時間の速い 8 件だけが CPU 計測される」条件がある（矛盾ではなく追加条件）
- 指示書の README 例は bounty ページへのリンクを要件としたが、repo_readme の必須は「make.fun のページへのリンク」で、bounty ページ自体へのリンクは推奨。両方満たしている
