# Re:Wear AI Outfit Creator

## Features
- Upload random clothing items from the user's own closet.
- Mode 1 — Use all my items: asks the AI to include every selected piece (maximum 6 per request).
- Mode 2 — Smart styling: selects a practical subset, prioritizing top, bottom, outerwear, shoes, bag and accessory categories, then asks AI to choose a wearable combination.
- Everyday-wearable styling: practical, comfortable, balanced colors, realistic layering.
- AI result appears on a faceless mannequin. If the API fails, the website displays the error rather than substituting a preset outfit.

## Deploy
Deploy the complete folder to Netlify through GitHub. Configure `RAPIDAPI_KEY` in Netlify environment variables, then redeploy. This is a real API integration but generation quality depends on the third-party model. The model receives a reference board of the uploaded pieces; it may still omit or alter some garment details. The Smart mode currently uses category-based preselection plus AI styling, not a separate computer-vision wardrobe-ranking model.
