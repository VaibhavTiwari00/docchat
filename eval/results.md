# Evaluation results

**Setup**

- **Document:** `eval/docs/handbook.pdf`, a 12-page handbook of a fictional company. Every fact in it is invented, so the model cannot answer from training data.
- **Questions:** 20 in `eval/questions.json`.
  - 15 answerable: paraphrased, near-miss numbers, one needing two sections, three in Hinglish.
  - 5 unanswerable, each close to a real topic.
- **Models:** Gemini `gemini-3.5-flash-lite` for answers and judge; Voyage `voyage-4-lite` (1024 dims) for embeddings.
- **Retrieval threshold:** `MIN_SIMILARITY` 0.35.
- **Run date:** 22 December 2026, with `npm run eval -- --chunk-size N --overlap N --top-k N`.

| Chunk size | Overlap | Top-k | Chunks | Hit rate | Judge correct | Keyword match | Refusal accuracy | False refusals | Avg latency | Avg tokens in / out |
| ---------- | ------- | ----- | ------ | -------- | ------------- | ------------- | ---------------- | -------------- | ----------- | ------------------- |
| **400**    | **60**  | **3** | **34** | **100%** | **100%**      | **100%**      | **100%**         | **0**          | **2.6 s**   | **345 / 17**        |
| 400        | 60      | 5     | 34     | 100%     | 100%          | 100%          | 100%             | 0              | 3.3 s       | 402 / 18            |
| 800        | 120     | 3     | 16     | 100%     | 100%          | 100%          | 100%             | 0              | 3.1 s       | 420 / 18            |
| 800        | 120     | 5     | 16     | 100%     | 100%          | 100%          | 100%             | 0              | 2.6 s       | 470 / 18            |
| 1200       | 180     | 5     | 12     | 93%      | 93%           | 93%           | 100%             | 1              | 3.1 s       | 479 / 15            |
| 1200       | 180     | 8     | 12     | 93%      | 93%           | 93%           | 100%             | 1              | 2.9 s       | 506 / 15            |

**Winner: chunk size 400, overlap 60, top-k 3.**

## Conclusion

1. Small chunks win. At 1200 characters each page becomes one chunk. Its embedding then mixes several topics, so the Hinglish overtime question (q15) fell below the 0.35 threshold and was wrongly refused.
2. With 400/60/3 every answerable question was found and answered correctly, and the prompt is the cheapest: about 27% fewer input tokens than 800/120/5, the default until now.
3. Raising top-k did not improve accuracy on this document; it only added tokens. Top-k 8 did not rescue q15, because the threshold filtered the chunk out, not the rank.
4. All 30 unanswerable runs (5 questions × 6 configs) returned "not found". The threshold and the prompt rule together prevented invented answers, even for near-topic traps like the international hotel limit.
5. Limits:
   - The document is small and the set has only 20 questions, so one question equals 7 points.
   - Latency differences (2.6–3.3 s) are within run-to-run noise.
   - A longer, messier real document is the next test before trusting these numbers further.

Raw results of every run, including an earlier run on an easier question set, are in `eval/runs.jsonl`.
