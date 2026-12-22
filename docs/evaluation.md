# AILIS evaluation results · December 2026

[简体中文](evaluation.zh-CN.md) · [Overview](../README.md)

## GAIA validation · full V3 run

The 21 December run used GPT-6.3 Astra, xhigh, temperature 0, with a separate workspace and session per question. **165 / 165 completed**, including 38 attachment cases. The visible-answer adapter matched **126 / 165 (76.36%)**. The other 39 require review. A completed task is not necessarily a correct answer.

| Recorded usage | Tokens |
| --- | ---: |
| Input | 74,486,498 |
| Cached input | 71,048,685 |
| Uncached input | 3,437,813 |
| Output | 333,390 |

Input cache share = sum of cached input / sum of input = **95.38%**. This is not a first-request hit rate or a monetary saving. The previous 94/122 used answer review and different models and budgets. Neither a gain nor a regression can be inferred from those two percentages.

[Offline verification](../evals/gaia-v3/README.md) checks file identities and can replay scoring with the original authorized archive. No private prompts, credentials or answer files are distributed. The release integrates a different desktop shell; it has not rerun the benchmark.

## Memory and historical task runs

- [LoCoMo](evaluation-locomo-20261218.md): 1,315 / 1,540 regular questions (85.39%); 440 / 446 adversarial choices are counted separately. Recall access differed between systems. [Per-item metrics](evaluation/locomo-20261218.csv).
- [Agents’ Last Exam](evaluation-ale-20261012.md): 49.35/100 mean reward including partial credit on 98 tasks, GPT-6 Luna / xhigh.
- Terminal-Bench 2.1: 65 passes among 87 valid tasks of 89, GPT-5.6 Luna / Max. [Archived scorecard](assets/benchmarks/ailis-evaluation-20261016.en.svg).

These are separate project evaluations. Do not average them or treat them as official leaderboard submissions.
