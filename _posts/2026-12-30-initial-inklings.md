---
title: Initial Inklings
date: 2026-12-30
topic: compression
series: Hutter Prize
---

## Introduction

Inspired by a [YouTube video](https://youtu.be/qbsb9DpdZ6s?si=ppOpE8p11bf_1eyx) I watched on a whim on my couch at home, I have decided to begin tinkering around with the [Hutter Prize](http://prize.hutter1.net/). After establishing a foundation in the theory of lossless compression and classical techniques, I forked the [strongest entry at the time](https://github.com/RileyLeff/cmix-neif-brainfreeze), Riley Leff’s brainfreeze, and started running experiments. This document covers two initial ideas: sweeping the size penalty and tokenization.

## Setup and Baselines

In order to take stock of where you want to go, you must understand where you are starting from. To this end, I began by understanding how Riley’s final Hutter score S of 92.4 MB is broken down. Starting with the brainfreeze transformer, Riley published a loss of 1.407217 (on an L4, we got 1.406933 bits per token. On an A100, we got 1.406935 bits per token). Because the transformer runs on a preprocessed stream and not the raw enwik9 text, the 1 billion bytes become a 488 MB byte stream, with 487,298,491 scored tokens. Here, each token is one byte of the preprocessed stream. So, the brainfreeze transformer itself compresses enwik9 down to about 85.7 MB. The brainfreeze transformer’s packed weights come out to about 3.22 MB. Because the transformer must be used in both the compressor and decompressor, its weights count twice. Put together, in addition to about 2.7 MB of additional data not explicitly scored by the transformer, the transformer itself compresses enwik9 into 85.7 + 2 × 3.22 + 2.7 ≈ 94.8 MB. Importantly, the transformer is not the only part of the compression. There is a mix of classical models that contribute to improving the predictions, bringing the final score down to 92.4 MB. Any submission must beat this by at least 1%, so in order to be eligible for any prize, we must shave off at least 924 KB. This is not accounting for future prize-eligible submissions, which, given the pace of the prize in recent months, will certainly raise the bar further.

The experiments presented here use these numbers to help guide the interpretation of results and decisions on what ideas to pursue versus others. Additionally, because the present experiments focus on improvements to the transformer, we adopted a score proxy that estimates our Hutter score improvement:

$$\Delta S \approx 2\,\Delta(\text{packed weight bytes}) + \Delta(\text{bits per token})\cdot\frac{487{,}298{,}491}{8},$$

so 0.001 fewer bits per token results in estimated savings of about 61 KB. Importantly, the score proxy should not be taken at face value. In the final solution, the transformer is not the only model contributing to predictions. Its predictions are mixed with a multitude of other classical models, which help correct errors in each other’s predictions. Any improvement we make to the transformer in terms of prediction quality will therefore be less pronounced. Thus, the score proxy is an overestimate of our expected change in the Hutter score.

## Size Penalty Sweep

The brainfreeze transformer is trained not only to model enwik9, but also to do it with weights that can be packed as small as possible. One may tune the strength of this weight penalty using a parameter λ, dictating how much prediction quality the model gives up to keep its weights small. Ideally, we choose the λ such that our Hutter score is minimized. So, we worked out what a theoretical λ would look like and tested values around the λ that Riley reported in the final brainfreeze transformer.

### Setup

Abstracting away a few details, the loss function used to train the brainfreeze transformer is:

$$\mathcal{L} = \lambda R + \frac{1}{|\text{batch}|}\sum_{t\,\in\,\text{batch}} -\ln p(x_t \mid x_{<t})$$

where λ is a scaling term, R is an estimate of the size of the packed weights in bits, and the second term is the cross-entropy loss. From now on, we will write the cross-entropy loss as CE. Note that the original loss function also included a distillation term relative to a stronger teacher model, but its weight annealed to 0 by the end of training. So, the final epochs of Riley’s training run, and subsequently all of our runs, optimize only the two terms as written above.

The main thing to notice is that this loss takes the form of the Hutter score, assuming we are only shipping the transformer. Specifically, the Hutter score is $$S = 2R + \mathrm{CE}\cdot N/\ln 2$$. We get 2R because we must ship the packed weights twice. We get $$\mathrm{CE}\cdot N/\ln 2$$ because CE represents the average loss per token, N is the total number of scored tokens, and we must divide by ln 2 because CE is represented as nats instead of bits. Ideally, the loss function we use in training the transformer directly minimizes this S. Multiplying S by ln 2/N gives CE + (2 ln 2/N)·R, so λ\* = 2 ln 2/N ≈ 2.8 × 10⁻⁹.

Riley trained the brainfreeze transformer with a reported λ = 5.8 × 10⁻⁹. Given that our theoretical optimal λ is 2.8 × 10⁻⁹, we may achieve better performance using this size penalty. Our experiments started from Riley’s shipped weights, and continued training the brainfreeze transformer on all of enwik9. We trained for 3 epochs over λ = 0, 2.8 × 10⁻⁹, 5.8 × 10⁻⁹. The 5.8 × 10⁻⁹ level acts as the control for continued training of 3 epochs. We report the CE (bits per token) on small samples A and B, which were part of the training text and additionally report our score proxy ΔS, as defined above.

### Results

| λ                    | CE on A  | CE on B  | Packed weights | ΔS vs baseline (A / B) |
| -------------------- | -------- | -------- | -------------- | ---------------------- |
| baseline (shipped)   | 1.436760 | 1.364649 | 3,223,848 B    | —                      |
| 5.8 × 10⁻⁹ (Riley's) | 1.436456 | 1.364364 | 3,224,276 B    | −17.7 / −16.5 KB       |
| 2.8 × 10⁻⁹           | 1.436839 | 1.364788 | 3,229,632 B    | +16.4 / +20.0 KB       |
| 0                    | 1.437214 | 1.365038 | 3,479,909 B    | +539.8 / +535.8 KB     |

Unsurprisingly, the size of the packed weights increased as λ decreased. However, surprisingly, we observed worse predictive ability on enwik9. That is, as we reduced the size penalty, CE increased. So, of our tested λ, Riley’s λ = 5.8 × 10⁻⁹ was the best, despite our “theory” stating λ = 2.8 × 10⁻⁹ would minimize our Hutter score.

### Why Riley’s λ beats the theory

Our theory assumes that training finds the weights that minimize CE + λR. Quantization-aware training (QAT) breaks that assumption. Quantization in the brainfreeze transformer stores each weight as an integer code from −7 to 7, times a scale shared by its row. QAT uses the quantized weights in the forward pass but applies the gradients to the full-precision weights. The gradient therefore says how the loss changes for a small change around the quantized value. It says nothing about what happens when the full-precision weight crosses a rounding boundary, say from 2.49 to 2.51, and its code jumps from 2 to 3. Every code change is one full integer step whose effect on the loss the gradient does not describe.

The size penalty λ turns out to matter here. To have a useful gradient (i.e. one that is not 0 everywhere), R is computed through a soft assignment of the full-precision weights to codes. As a result, its gradient pulls each weight toward the center of its code, especially toward common, cheap codes like 0, and away from rounding boundaries. So λ does not only work to shrink the weights, it works to keep the codes stable. With λ = 0, nothing holds the weights in place, so we expect them to drift across rounding boundaries, resulting in codes that flip back and forth, which would show up as higher CE. So, under QAT, a larger λ reduces this code flipping, which contributes to lowering CE loss. This is one possible explanation for why λ = 5.8 × 10⁻⁹ performs better than our tested values of λ = 0 and 2.8 × 10⁻⁹.

Another consideration is that the transformer alone does not make up the full compressor in the final solution. In actuality, a mixer combines the transformer’s prediction for each bit with those of many other models (PPMd, context models, a match model), and only the mixed probability is coded. When the transformer improves on text the other models already predict well, the mixed probability barely changes, so that part of the gain never reaches the score. If only a fraction (1 − f) of a CE gain survives the mixing, $$S \approx 2R + (1-f)\,\mathrm{CE}\cdot N/\ln 2$$ and $$\lambda^* = \frac{2\ln 2}{(1-f)N}$$. Riley’s λ corresponds to f ≈ 0.5. In other words, the other models partly cancel out the transformer’s mistakes, but they don’t cancel out its size, so each weight bit should be priced higher. Because the other models absorb part of the transformer’s CE gains, the best λ for the full compressor is higher than the best λ for the transformer alone.

### Limitations

This experiment comes with numerous limitations. First, we measured CE only on samples of the full training text, not on all of enwik9. We also never ran the full compressor. So, our score measurements should be taken as a proxy rather than conclusive evidence. Additionally, each λ was only run once, with no repeated run on a different seed, so we do not have error estimates. We only tested λ at or below Riley’s original value, so we are unable to say if his λ = 5.8 × 10⁻⁹ is optimal, just that lowering λ likely hurts. All runs are 3-epoch continuations from the shipped weights, so they test λ near his solution, rather than training from scratch. Finally, both explanations for why Riley’s λ beats ours are untested. For the QAT effect, counting how many codes change between epochs for λ = 0 versus 5.8 × 10⁻⁹ would test it. For the mixers, running the full compressor on two weight sets with a known CE difference would measure f.

## Tokenization

Rather than making changes that directly reduce the Hutter score S, sometimes it is valuable to target changes that affect other parts of the compressor’s performance. Specifically, reducing the amount of time that the transformer spends on inference can free up time for other ideas that do contribute to directly reducing S. Tokenization is one such idea: by conducting inference on longer tokens or words rather than individual bytes, the transformer takes fewer steps over enwik9. Tokenization also lets a fixed context window hold more text, which could improve prediction as well. An idea that reduces S while also saving time would be very promising. So, we tested how tokenization affects both our ability to model enwik9 and how much compute inference takes.

### Setup

To avoid retraining a brainfreeze-sized transformer from scratch, all experiments in this section used a small stand-in transformer (6 layers, width 256, about 5M weights), trained from scratch. We compared two models with the same 6 transformer layers (width 256, 4.7M weights), the same input, and the same training (3 passes over all of enwik9). They differed only in vocabulary:

- **Bytes:** 257 tokens (the 256 bytes plus a start marker), with separate embedding and unembedding matrices (2 × 257 × 256 weights). Context of 1,024 tokens.
- **Words:** 8,097 tokens: the 257 byte tokens, plus the 3,920 most common words from brainfreeze's dictionary, plus the same 3,920 words with a leading space. Anything not covered falls back to bytes, and the token stream is about 25% shorter. To halve the weight cost of the larger vocabulary, we tied the embedding and unembedding matrices (one shared 8,097 × 256 matrix). Context of 760 tokens, about the same amount of text as the byte model's 1,024.

To estimate noise, we trained the byte model twice with different seeds. We report bits per byte of the original stream, so the two vocabularies are directly comparable on a sub-sample B of the training text.

### Results

| Model         | Bits per byte (sample B) |
| ------------- | ------------------------ |
| Bytes, seed 1 | 1.7429                   |
| Bytes, seed 2 | 1.7420                   |
| Words         | 1.7329                   |

Word tokens predicted text by 0.58% better at best, about 11× the difference between the two byte seeds. So tokenization does help prediction. The question is whether it pays for itself.

### Is tokenization worth it?

Our results do not support the case for tokenization. There are two distinct reasons it did not pay off as much as we expected.

First, the gain in prediction does not outweigh the added weights. Because using word tokens results in a larger total vocabulary, the size of our embedding and unembedding matrices must increase accordingly. At the brainfreeze transformer’s width, the larger embedding matrix would add about 1.5M weights, which gets packed to about 0.5 MB, and so contributes an added 1 MB to the final Hutter score, since weights get counted twice. A 0.58% gain on brainfreeze’s transformer would be worth at most about 0.5 MB (assuming mixers do not absorb any gain). So, tokenization would lose at least about 0.5 MB.

Second, it does not save time. The Hutter Prize requires everything to run on a single CPU core. A larger vocabulary means a larger unembedding matrix: computing the logits over 8,097 tokens costs about 2M multiply-adds per step at width 256 (about 1.5M at brainfreeze’s width of 192). For LLMs served on GPUs, this matters little: GPU inference is usually limited by memory bandwidth rather than compute, so fewer, larger steps are faster, and extra computation is spread over thousands of cores. On a single core, time follows the number of multiply-adds. We take 25% fewer steps, but each step costs more, so compute per byte of enwik9 stays about the same. Moreover, the rest of brainfreeze’s engine (the mixers and the other models) still runs once per bit, so word tokens don’t speed it up at all.

Large language model providers can afford to use tokenizers because shorter sequences make training and inference much cheaper on the GPUs that they deploy models on, and at their scale the added embedding parameters are a minor cost. In the Hutter Prize, the transformer is so small that the embedding matrices are no longer negligible, and the compute savings don’t make up for their size.

### Limitations

This experiment also comes with several limitations. First, all results come from a 5M-parameter stand-in, not brainfreeze, so a larger model might benefit from word tokens differently. We measured only on sample B, which is part of the training text, not on all of enwik9, and we never ran the full compressor, so we don’t know how much of the gain the mixers would absorb. Each setting was run once, with a single extra byte-model seed as our only noise estimate. The word model also differed from the byte model in two ways, its vocabulary and its tied embedding and unembedding matrices, and we didn’t test tying separately. We tested only one vocabulary, brainfreeze’s own word dictionary, not other tokenizers such as BPE or different vocabulary sizes. Finally, the time and score costs at brainfreeze’s scale are estimates from multiply-add and weight counts, not measured runs. Timing both models on the judging hardware, and training a brainfreeze-width model with each vocabulary, would test them directly.

## Conclusion

Overall, neither of these ideas moved us meaningfully towards our target. However, our results are still informative. We found that, when continuing from Riley’s weights, lowering his size penalty made the score worse. Continued training for three epochs using the original size penalty gained only 17 KB. Additionally, while word tokens do improve prediction, these gains are outweighed by a larger embedding matrix. Moreover, because of the compute limitations of the Hutter Prize, we do not experience the time savings we might expect to receive from tokenization when conducting inference on GPUs or even multi-core CPUs. The journey continues.

P.S. Shoutout to Riley Leff for sparing some time to meet with me and discuss some advice on how to approach the Hutter Prize!
