# AILIS evaluation results · December 2026

[简体中文](evaluation.zh-CN.md) · [Overview](../README.md)

## GAIA validation · full V3 run

**147 / 165 correct after answer review (89.09%).** The V3 run started on 21 December with GPT-6.3 Astra, xhigh, temperature 0. Each question had a separate workspace and session. All 165 tasks completed, including 38 with attachments.

| Difficulty | Tasks | Automatic matches | Added on review | Reviewed correct | Accuracy |
| --- | ---: | ---: | ---: | ---: | ---: |
| Level 1 | 53 | 46 | 4 | 50 | 94.34% |
| Level 2 | 86 | 64 | 13 | 77 | 89.53% |
| Level 3 | 26 | 16 | 4 | 20 | 76.92% |
| **Total** | **165** | **126** | **21** | **147** | **89.09%** |

The automatic extractor matched 126 answers (76.36%). Codex reviewed the other 39 saved responses offline against the questions and references, without generating new answers. Only the stated conclusion counted, not a reference value mentioned in passing. This is a project review, not independent human grading or an official GAIA score.

- **19 responses** gave the reference answer explicitly, including in link labels, sentences and formulas. In some cases the extractor picked an intermediate value. These bring the score to **145 / 165 (87.88%)**.
- **2 equivalent answers** also counted: index 56 used another name for the same character; index 60 supplied the unrounded value and rounded as requested. Each is worth about 0.61 percentage points.
- **18 responses** received no credit. These include different answers, a non-answer and index 147, which reduced numerical precision without a rounding instruction. All 165 tasks remain in the denominator.

The [39 review decisions](../evals/gaia-v3/answer-review.json) use zero-based indices from the original run and give a reason for each decision without disclosing questions or answers.

| Recorded usage | Tokens |
| --- | ---: |
| Input | 74,486,498 |
| Cached input | 71,048,685 |
| Uncached input | 3,437,813 |
| Output | 333,390 |

Input cache share = sum of cached input / sum of input = **95.38%**. This is not a first-request hit rate or a monetary saving. The previous 94/122 covered a subset with a different model and budget. Neither a gain nor a regression can be inferred from those two percentages.

[Offline verification](../evals/gaia-v3/README.md) checks file identities and can replay scoring with the original authorized archive. No private prompts, credentials or answer files are distributed. The release integrates a different desktop shell; it has not rerun the benchmark.

## Memory and historical task runs

- [LoCoMo](evaluation-locomo-20261218.md): 1,315 / 1,540 regular questions (85.39%); 440 / 446 adversarial choices are counted separately. Recall access differed between systems. [Per-item metrics](evaluation/locomo-20261218.csv).
- [Agents’ Last Exam](evaluation-ale-20261012.md): 49.35/100 mean reward including partial credit on 98 tasks, GPT-6 Luna / xhigh.
- Terminal-Bench 2.1: 65 passes among 87 valid tasks of 89, GPT-5.6 Luna / Max. [Archived scorecard](assets/benchmarks/ailis-evaluation-20261016.en.svg).

These are separate project evaluations. Do not average them or treat them as official leaderboard submissions.
