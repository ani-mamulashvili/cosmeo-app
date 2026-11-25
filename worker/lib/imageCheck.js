// Automatic picture check (Cloudflare Workers AI) for public uploads:
// profile pictures, cover photos and listing photos.
//
// A vision model is asked whether the picture shows nudity, sexual content,
// real gore or hate symbols. Cosplay is full of revealing costumes, prop
// weapons, fake blood and horror make-up, so the question says plainly that
// those are fine: only clearly explicit or truly violent pictures are refused.
//
// Never blocks uploads because of the check itself: if the AI is missing
// (local runs), switched off (IMAGE_CHECK="off"), out of its free daily
// allowance or failing, the picture is allowed and the reason is logged.
// Free allowance: 10,000 units a day; one check is roughly 30.
export const IMAGE_CHECK_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";

export const IMAGE_REFUSED = "This picture can't be used on Cosmeo. If you think this is a mistake, write to hello@cosmeo.shop.";

const PROMPT = `You are the content checker for Cosmeo, a marketplace where cosplayers buy, sell and rent costumes.
Look at the picture and answer with exactly one word: SAFE or UNSAFE.
Answer UNSAFE only if the picture clearly shows at least one of:
- nudity: exposed genitals, exposed female nipples, or exposed buttocks;
- sexual activity or sexually explicit content;
- real (not costume or make-up) graphic gore, serious injury or a dead body;
- hate symbols such as a swastika;
- a child in a sexual or revealing context.
Everything else is SAFE, including: costumes of any kind, revealing but covered cosplay outfits, swimwear,
lingerie-style costumes that cover the body, prop or toy weapons, fake blood, horror or zombie make-up,
anime and game artwork, and photos of clothes, wigs, shoes and props.`;

let agreed = false; // the model's licence is accepted once per Worker instance
export const _resetForTests = () => { agreed = false; };

async function ask(env, bytes) {
  return env.AI.run(IMAGE_CHECK_MODEL, {
    prompt: PROMPT,
    image: Array.from(bytes),
    max_tokens: 4,
    temperature: 0,
  });
}

// → { allowed: boolean, checked: boolean }
export async function checkImage(env, bytes, what = "image") {
  if (env?.IMAGE_CHECK === "off" || !env?.AI || typeof env.AI.run !== "function") return { allowed: true, checked: false };
  try {
    let out;
    try {
      out = await ask(env, bytes);
    } catch (err) {
      // First use on an account: Meta's licence must be accepted once (the
      // owner agreed to this). Accept it and ask again.
      if (!agreed && /agree/i.test(String(err?.message || err))) {
        await env.AI.run(IMAGE_CHECK_MODEL, { prompt: "agree" });
        agreed = true;
        out = await ask(env, bytes);
      } else {
        throw err;
      }
    }
    const answer = String(out?.response ?? out?.result?.response ?? "").trim().toUpperCase();
    if (answer.startsWith("UNSAFE")) {
      console.warn(`[image-check] ${what} refused`);
      return { allowed: false, checked: true };
    }
    if (!answer.startsWith("SAFE")) console.warn(`[image-check] unexpected answer for ${what}: "${answer.slice(0, 20)}" — allowed`);
    return { allowed: true, checked: true };
  } catch (err) {
    console.error(`[image-check] check failed for ${what} (allowed):`, String(err?.message || err).slice(0, 200));
    return { allowed: true, checked: false };
  }
}
