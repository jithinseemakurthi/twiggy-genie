# Genie reply adapter

Genie uses SmolLM2 135M with a supervised output adapter for three reply styles. Menu rules select eligible dishes and enforce diet, allergy, and budget limits. The adapter helps the pretrained model lead with price, nutrition, or the reason for a recommendation. The base weights stay frozen and the tuned output weights ship with the Vercel function.

Training pairs authored follow-up questions with actual demo catalogue prices and the illustrative nutrition estimates in shared/nutrition.ts. It uses no account data or chat history. The test split holds out both dish names and question wording. The score in genie-evaluation.json measures whether the reply leads with the requested detail. It does not measure clinical accuracy or unrestricted chat quality.

Run the following from the repository root to reproduce training.

```sh
npm ci
node --import tsx server/download-cloud-replies.ts
node --import tsx training/train-genie.ts
```

The training script compares the adapted and unadapted model on the held-out examples before writing the adapter. Deployment loads the checked-in adapter and downloads the pinned base weights at build time. No training or third-party inference runs during requests.
