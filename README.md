# Re:Wear — AI Outfit Creator

## What this project does
- Upload clothing photos from a user's own wardrobe.
- Select **Use all my items** or **Smart styling**.
- Choose occasion and season.
- Send the selected items to a Netlify Function that prepares a reference board and calls the Try-On Diffusion API through RapidAPI.
- Display the returned image on the page, with download and local save options.
- If the AI provider is not configured or returns an error, show the actual error. The website does not substitute demo outfits.

## Deploy
1. Deploy this folder to Netlify with GitHub or Netlify's supported Git deployment.
2. In Netlify, open **Site configuration → Environment variables**.
3. Add `RAPIDAPI_KEY` with your own key for the `try-on-diffusion.p.rapidapi.com` API.
4. Redeploy the site.

AI generation is not live until a valid provider subscription/key is configured. Provider pricing, quota, availability and output quality are controlled by the third party. The AI receives a combined reference board, so exact garment preservation and inclusion cannot be guaranteed.
