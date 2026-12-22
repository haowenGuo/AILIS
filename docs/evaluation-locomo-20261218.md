# LoCoMo: long-term conversational QA

December 18, 2026 · [简体中文](evaluation-locomo-20261218.zh-CN.md) · [Scorecard](evaluation.md) · [Per-question CSV](evaluation/locomo-20261218.csv)

AILIS answered **1,315 of 1,540 regular questions correctly (85.39%)**. Codex answered **806 correctly (52.34%)**. Both used GPT-6.3 Astra / xhigh, but their memory tools and access to past messages differed. This local comparison measures the two configurations, not the effect of a retrieval algorithm alone. It is neither an official ranking nor a test of a released installer.

## Accuracy

| Regular questions (category) | AILIS | Codex |
| :--- | ---: | ---: |
| Multi-hop (1) | 196 / 282 · 69.50% | 123 / 282 · 43.62% |
| Temporal (2) | 277 / 321 · 86.29% | 169 / 321 · 52.65% |
| Open-domain (3) | 69 / 96 · 71.88% | 54 / 96 · 56.25% |
| Single-hop (4) | 773 / 841 · 91.91% | 460 / 841 · 54.70% |
| **All regular questions** | **1,315 / 1,540 · 85.39%** | **806 / 1,540 · 52.34%** |

Both systems answered 774 correctly. Only AILIS got 541 right, only Codex got 32 right, and both missed 193.

- **Adversarial questions (category 5):** Each system chose between “not mentioned” and a distractor. AILIS scored 440 / 446 (98.65%); Codex scored 427 / 446 (95.74%). These questions do not count toward regular QA accuracy.
- **Word overlap:** On the regular questions, LoCoMo's scoring functions gave mean token-F1 scores (×100) of 43.40 for AILIS and 29.49 for Codex. F1 and blind QA accuracy measure different things.

## The 225 AILIS answers marked incorrect

| Evidence in the last model input snapshot | Questions | CSV label |
| :--- | ---: | :--- |
| No memory tool call | 50 | `no_call` |
| Tool called, no annotated utterance matched | 21 | `none` |
| Some annotated utterances matched | 36 | `part` |
| All annotated utterances matched | 108 | `all` |
| Latest session only, mixed sessions or unresolved annotation | 10 | `other` |

The first four rows cover questions whose evidence came entirely from earlier sessions. We matched full utterance text in messages and tool outputs, ignoring case, spacing and escape characters. **A match does not prove the model used the evidence. A missing match does not rule out a useful summary.** These counts measure coverage, not causes.

For example, on item 1834, search found line 430, but the model's code kept only lines 1–285. On item 0581, the input mentioned resetting a game high score, yet the answer omitted it. On item 0373, the year in the question differed from the date of the annotated conversation. We retained the original grades.

## Tokens and latency

| Metric | AILIS | Codex |
| :--- | ---: | ---: |
| Total input tokens | 57,325,497 | 53,961,355 |
| Cached share of input | 87.21% | 71.16% |
| Mean uncached input tokens per question | 3,691.60 | 7,836.59 |
| Total output tokens | 321,681 | 542,990 |
| Answer only, P50 / P95 | 16.675 / 34.688 s | 12.446 / 21.864 s |
| Per-question setup plus answer, P50 | 16.687 s | 19.794 s |

Token counts cover all 1,986 valid answer pairs. The cache rate divides total cached tokens by total input tokens. Latency covers the 1,919 matched questions in the parallel phase with five shared workers, excluding 67 serial AILIS answers and their counterparts. Setup includes restoring memory for each question. Timings exclude ingestion, initial memory construction, failed attempts and grading.

## How to check the results

1. Both systems received the same [10 LoCoMo conversations](https://github.com/snap-research/locomo/blob/3eb6f2c585f5e1699204e3c3bdf7adc5c28cb376/data/locomo10.json) in order, with dates, speakers and image captions. Each built its own memory from earlier sessions and received the last session as current context. Each question started from an isolated snapshot. The prompts matched, specified no evidence to retrieve and allowed no answer write-back.
2. AILIS C used a summary and EXEC memory tools to search the index, read episodes and check historical text. Codex used native app-server memory and dedicated tools with shell and web search disabled. Neither system could use external sources. The same model setting did not guarantee identical tools, context or token use.
3. Separate sessions of the same model at medium effort graded anonymized answers against the question and reference, without system names or full histories. Different answers went into separate shuffled batches; identical answers shared one grade. The judge passed 48 / 48 synthetic controls. Reference and judging errors remain possible.
4. CSV `item` numbers follow dataset order, starting at 1. Average `*_blind` and `*_f1` separately for regular questions. The latter uses the [pinned scoring functions](https://github.com/snap-research/locomo/blob/3eb6f2c585f5e1699204e3c3bdf7adc5c28cb376/task_eval/evaluation.py). Average `*_choice` for adversarial questions. Blank fields do not apply. For latency, filter to `parallel_pair=1` and use nearest-rank percentiles in milliseconds. The CSV supports aggregate checks without publishing transcripts or model responses.
