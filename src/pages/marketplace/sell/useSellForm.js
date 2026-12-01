// Sell form: all of the form's data and logic (photo uploads, checks,
// publishing). The step components only display it; see SellForm.jsx.
import { useState, useRef, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useToast } from "@/hooks/useToast";
import { useLocation } from "wouter";
import { api } from "@/lib/api";
import { MAX_IMAGES_PER_LISTING } from "@/lib/imageUtils";
import { useTranslation } from "react-i18next";
import { validateListingTitle } from "../../../../shared/titleValidation.js";
import { CATEGORIES } from "./sellOptions";
import { useAuth } from "@/hooks/useAuth";
import { loadDraft, saveDraft, clearDraft } from "./sellDraft";
import { payNow } from "@/lib/payNow";

// editId: the listing being edited (the form opens with its values and
// "Publish" saves the changes), or nothing for a new listing.
// extra: over the free 3 — the listing is created hidden and the member pays for it.
// initialEventId: /sell?event=5 (from an event page) pre-selects that event.
export function useSellForm({ editId = null, extra = false, initialEventId = null } = {}) {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const { t } = useTranslation();

  const detailsSchema = z.object({
    title:       z.string().superRefine((val, ctx) => {
      const error = validateListingTitle(val);
      if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, message: t("titleMin") });
    }),
    description: z.string().min(10, t("descriptionMin")),
    fandom:      z.string().optional(),
  });

  const [step, setStep]         = useState(0);
  const [direction, setDir]     = useState(1);
  const [category, setCategory] = useState("");
  const [city, setCity]         = useState("");
  const [isForSale, setIsForSale] = useState(true);
  const [isForRent, setIsForRent] = useState(false);
  const [salePrice, setSalePrice] = useState("");
  const [rentPrice, setRentPrice] = useState("");
  const [brand, setBrand] = useState("");
  // Optional "for event X" tag: upcoming events to choose from (+ the edited
  // listing's own event, even when it's over).
  const [eventId, setEventId] = useState(initialEventId ? String(initialEventId) : "");
  const [eventOptions, setEventOptions] = useState([]);
  useEffect(() => {
    api.events.list().then((list) => setEventOptions((prev) => {
      const extra = prev.filter((e) => !list.some((x) => x.id === e.id));
      return [...(list || []), ...extra];
    })).catch(() => {});
  }, []);

  // ── Rental-specific fields ──────────────────────────────────────────────
  // Only ever shown/used when isForRent is true — see the conditional block
  // in STEP 2 below. Sale/commission listings never read these.
  const [depositAmount, setDepositAmount]   = useState("");
  const [rentalDuration, setRentalDuration] = useState(""); // "1_day" | "3_days" | "1_week" | "custom"
  const [rentalDurationCustom, setRentalDurationCustom] = useState("");
  const [sizeOption, setSizeOption]   = useState(""); // "XS" | "S" | "M" | "L" | "XL" | "2XL" | "custom"
  const [sizeCustom, setSizeCustom]   = useState("");
  const [heightRange, setHeightRange] = useState("");
  const [measurements, setMeasurements] = useState("");
  const [shoeSize, setShoeSize]       = useState("");
  const [includedItems, setIncludedItems] = useState([]); // array of INCLUDED_ITEM_OPTIONS ids
  const [condition, setCondition]     = useState("");
  const [careInstructions, setCareInstructions] = useState("");
  const [deliveryMethod, setDeliveryMethod] = useState(""); // "pickup" | "shipping" | "both" — every listing
  const [deliveryError, setDeliveryError] = useState(false);
  const [damagePolicy, setDamagePolicy] = useState("");

  // Field-level rental errors, mirroring priceErrors/listingTypeError below —
  // persistent inline messages + highlighting, not just a toast.
  const [rentalErrors, setRentalErrors] = useState({});
  const depositRef  = useRef(null);
  const durationRef = useRef(null);
  const deliveryRef = useRef(null);

  const RENTAL_DURATION_OPTIONS = [
    { id: "1_day",  label: t("sl_dur_1d") },
    { id: "3_days", label: t("sl_dur_3d") },
    { id: "1_week", label: t("sl_dur_1w") },
    { id: "custom", label: t("sl_custom") },
  ];
  const SIZE_OPTIONS = ["XS", "S", "M", "L", "XL", "2XL", "custom"];
  const INCLUDED_ITEM_OPTIONS = [
    { id: "costume",     label: t("sl_inc_costume") },
    { id: "wig",         label: t("sl_inc_wig") },
    { id: "shoes",       label: t("sl_inc_shoes") },
    { id: "props",       label: t("sl_inc_props") },
    { id: "armor",       label: t("sl_inc_armor") },
    { id: "accessories", label: t("sl_inc_accessories") },
    { id: "other",       label: t("sl_inc_other") },
  ];
  const CONDITION_OPTIONS = [
    { id: "new",       label: t("sl_cond_new") },
    { id: "like_new",  label: t("sl_cond_like_new") },
    { id: "good",      label: t("sl_cond_good") },
    { id: "minor_wear", label: t("sl_cond_minor") },
  ];
  const DELIVERY_OPTIONS = [
    { id: "pickup",   label: t("sl_del_pickup") },
    { id: "shipping", label: t("sl_del_shipping") },
    { id: "both",     label: t("sl_del_both") },
  ];

  const toggleIncludedItem = (id) => {
    setIncludedItems(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };
  // ── Image upload state ─────────────────────────────────────────────────
  // `uploadedImages` holds every selected image (id/previewUrl/url/status),
  // regardless of where it is in its lifecycle. `uploadingImages` and
  // `uploadErrors` are derived/tracked explicitly below so the Next button's
  // disabled state, its label, and the step-advance guard all read from the
  // same source of truth instead of each re-deriving it ad hoc.
  const [uploadedImages, setUploadedImages] = useState([]);
  const [uploadErrors, setUploadErrors] = useState([]); // string messages from the most recent batch
  const [imageError, setImageError] = useState(false);
  const [uploading, setUploading] = useState(false); // true while a handleFileSelect batch is in flight
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess]   = useState(false);

  // Images currently mid-upload — the single source of truth for "is it safe
  // to advance past step 0 yet". Anything with status "uploading" still has
  // url === null, so letting the user proceed would carry a null image URL
  // into the pricing preview and, if not caught again at publish, into the
  // final listing payload.
  const uploadingImages = uploadedImages.filter((img) => img.status === "uploading");
  const isUploading = uploadingImages.length > 0;

  // Only /api/media/ URLs are durable listing images (written to R2).
  // /uploads/ paths are ephemeral local-disk fallbacks that don't survive
  // container restarts, so they are never valid for a published listing.
  const isValidMediaUrl = (url) =>
    typeof url === "string" && url.startsWith("/api/media/");

  // True when every selected image has finished uploading AND resolved to a
  // durable /api/media/ URL. Used to gate step-0 → step-1 navigation.
  const imagesReady =
    uploadedImages.length > 0 &&
    !isUploading &&
    uploadedImages.every((img) => img.status === "done" && isValidMediaUrl(img.url));

  // True when at least one image finished uploading but ended up with an
  // unusable URL (e.g. storage was unavailable for that request). Checked
  // separately from imagesReady so the user gets the right message.
  const hasBrokenImages = uploadedImages.some(
    (img) => img.status === "done" && !isValidMediaUrl(img.url)
  );

  // ── DIAGNOSTIC: trace every uploadedImages state change ───────────────
  // Fires on mount (empty []) and on every subsequent change so we can
  // pinpoint exactly when/where the array becomes empty unexpectedly.
  const stepRef = useRef(step);
  useEffect(() => { stepRef.current = step; });
  useEffect(() => {
    console.debug(
      `[sell:images] state change — step=${stepRef.current} count=${uploadedImages.length}`,
      uploadedImages.map(i => ({
        id: i.id?.slice(0, 8),
        status: i.status,
        url: i.url,
        previewUrl: i.previewUrl?.slice(0, 40),
      }))
    );
  }, [uploadedImages]);
  useEffect(() => {
    console.debug(`[sell:step] step changed → ${step} | uploadedImages.length=${uploadedImages.length}`);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Pricing / listing-type field-level validation ─────────────────────
  // Mirrors the toast (which can be missed/dismissed) with a persistent
  // inline message + highlighted field, and scrolls/focuses the first
  // invalid field so "Publish did nothing" never happens silently.
  const [priceErrors, setPriceErrors] = useState({ sale: "", rent: "" });
  const [listingTypeError, setListingTypeError] = useState(false);
  const salePriceRef = useRef(null);
  const rentPriceRef = useRef(null);
  const listingTypeRef = useRef(null);

  // "missing" | "invalid" | "" for a price-like input.
  const priceProblem = (raw) => {
    if (raw === "" || raw === null || raw === undefined) return "missing";
    const num = Number(raw);
    return !Number.isFinite(num) || num <= 0 ? "invalid" : "";
  };
  const validatePriceValue = (raw) =>
    ({ missing: t("sl_err_price_missing"), invalid: t("sl_err_price_invalid") })[priceProblem(raw)] || "";

  const scrollToAndFocus = (ref) => {
    ref?.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    ref?.current?.focus?.();
  };

  const fileInputRef = useRef(null);
  // Guards against re-entrant goNext() calls — e.g. a user clicking Next
  // several times in the same tick, before the disabled-button re-render
  // has actually landed. Without this, two rapid calls can both read the
  // same `step` from closure and both call setStep(s => s + 1), skipping a
  // step entirely.
  const navigatingRef = useRef(false);

  // "onTouched": checked when leaving a field, then again on every change, so
  // an error (e.g. a too-vague title) disappears as soon as it's fixed instead
  // of staying until the next blur.
  const { register, trigger, getValues, reset, watch, formState: { errors } } = useForm({
    resolver: zodResolver(detailsSchema),
    mode: "onTouched",
  });

  const STEP_LABELS = [t("stepCategory"), t("stepDetails"), t("stepPricing")];

  const goNext = async () => {
    // Re-entrancy guard: ignore this call entirely if a previous call is
    // still resolving (covers rapid repeated clicks and the async step-1
    // validation branch below).
    if (navigatingRef.current) return;
    navigatingRef.current = true;
    try {
      if (step === 0 && !category) {
        toast({ title: t("pickCategoryFirst"), variant: "destructive" });
        return;
      }
      if (step === 0 && uploadedImages.length === 0) {
        setImageError(true);
        return;
      }
      // Block navigating forward while any photo is still mid-upload, or if
      // one finished without a valid final URL — its `url` would still be
      // null/invalid at this point, so the pricing-step preview (and, if
      // this guard were ever bypassed, the final publish payload) would have
      // nothing but a possibly-already-revoked blob to fall back on. The
      // Next button is also disabled for the same condition below, so this
      // is a defense-in-depth check, not the only place this is enforced.
      if (step === 0 && hasBrokenImages) {
        toast({ title: t("sl_photo_not_saved"), variant: "destructive" });
        return;
      }
      if (step === 0 && !imagesReady) {
        toast({ title: t("sl_wait_photos"), variant: "destructive" });
        return;
      }
      if (step === 1) {
        const ok = await trigger(["title", "description"]);
        if (!ok) return;
      }
      console.debug(`[sell:nav] goNext step=${step}→${step + 1} | uploadedImages:`, uploadedImages.map(i => ({ id: i.id?.slice(0, 8), status: i.status, url: i.url })));
      setDir(1);
      setStep(s => s + 1);
    } finally {
      navigatingRef.current = false;
    }
  };

  const goBack = () => { setDir(-1); setStep(s => s - 1); };

  const handleFileSelect = async (e) => {
    let files = Array.from(e.target.files || []);
    // Reset the input value so selecting the exact same file again still
    // fires onChange (the browser won't re-fire change on an unchanged value).
    e.target.value = "";
    if (!files.length) return;

    // Cap the total at MAX_IMAGES_PER_LISTING — silently drop the overflow
    // and tell the user why, rather than uploading images that the backend
    // (createListingSchema's images.max(5)) would reject at publish time.
    const remainingSlots = MAX_IMAGES_PER_LISTING - uploadedImages.length;
    if (remainingSlots <= 0) {
      toast({ title: t("maxPhotosReached", { count: MAX_IMAGES_PER_LISTING }), variant: "destructive" });
      return;
    }
    if (files.length > remainingSlots) {
      toast({ title: t("maxPhotosReached", { count: MAX_IMAGES_PER_LISTING }), variant: "destructive" });
      files = files.slice(0, remainingSlots);
    }

    // Show an instant local preview (URL.createObjectURL) for each picked
    // file before the network upload even starts, so the UI never looks
    // unresponsive while the upload is in flight or if it's slow.
    //
    // Each pending item gets a stable `id` (via crypto.randomUUID) so that
    // the success/error handlers can match items by identity rather than by
    // object-reference. Reference-based matching (indexOf/includes) breaks
    // when React's reconciliation produces a new `prev` array whose items are
    // no longer the exact same references as those in `pending`, causing every
    // match to return -1 and leaving thumbnails with a revoked blob URL and
    // no real URL — i.e. a blank image that disappears after upload.
    const pending = files.map(file => ({
      id: crypto.randomUUID(),
      previewUrl: URL.createObjectURL(file),
      url: null,
      status: "uploading",
    }));
    setUploadedImages(prev => [...prev, ...pending]);
    setImageError(false);
    setUploadErrors([]); // clear stale errors from a previous batch
    setUploading(true);

    try {
      // Each photo is checked (real contents, size; iPhone HEIC handled) and
      // resized on its own, so one unreadable photo doesn't drop the others.
      const items = await api.upload.listingPhotos(files);
      // Important: do NOT call URL.revokeObjectURL inside a state updater.
      // React Strict Mode invokes state updaters twice — the first invocation
      // revokes the blob URL, then React discards that result and runs the
      // updater a second time with the original state. If React commits a
      // render between those two invocations (possible in concurrent mode),
      // the <img> src would briefly point at a revoked blob, producing a
      // broken image. Keep the blob alive here; the onLoad handler on each
      // <img> revokes it once the server URL has confirmed it loaded.
      const failedIds = new Set(pending.filter((_, i) => !items[i]?.url).map(p => p.id));
      setUploadedImages(prev => prev.flatMap(img => {
        const idx = pending.findIndex(p => p.id === img.id);
        if (idx === -1) return [img];
        if (failedIds.has(img.id)) return [];
        return [{ ...img, url: items[idx].url, status: "done" }];
      }));
      if (failedIds.size) {
        pending.forEach(p => { if (failedIds.has(p.id)) URL.revokeObjectURL(p.previewUrl); });
        const messages = files
          .map((f, i) => items[i]?.error && t("sl_photo_failed", { name: f.name || "photo", reason: items[i].error }))
          .filter(Boolean);
        setUploadErrors(messages);
        // Short pop-up (just the names); the reasons are listed under the photos.
        const names = files.filter((_, i) => items[i]?.error).map(f => f.name || "photo").join(", ");
        toast({ title: t("sl_photos_failed", { count: failedIds.size }), description: names, variant: "destructive" });
      }
    } catch (err) {
      // Drop the failed placeholders and free their object URLs so a failed
      // upload doesn't leave a permanently-spinning/broken thumbnail behind.
      setUploadedImages(prev => prev.filter(img => !pending.some(p => p.id === img.id)));
      pending.forEach(p => URL.revokeObjectURL(p.previewUrl));
      setUploadErrors(prev => [...prev, err.message || t("uploadFailed")]);
      toast({ title: t("uploadFailed"), description: err.message, variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };

  const removeImage = (idx) => {
    // Pull the item out first so we can revoke its blob URL outside the
    // state updater (revoking inside updaters is unsafe: Strict Mode calls
    // them twice, which means the blob gets revoked on the first invocation
    // and the component may briefly render a broken src before the second
    // invocation produces the final committed state).
    setUploadedImages(prev => {
      const removed = prev[idx];
      // Schedule revocation after this synchronous block; by then React has
      // committed the state and the element is unmounted / src has changed.
      if (removed?.previewUrl) {
        setTimeout(() => URL.revokeObjectURL(removed.previewUrl), 0);
      }
      const next = prev.filter((_, i) => i !== idx);
      if (next.length === 0) setImageError(true);
      return next;
    });
  };

  // Photo order: the first photo is the cover buyers see in the catalog. The
  // order here is the order saved with the listing.
  const moveImage = (from, to) => {
    setUploadedImages(prev => {
      if (to < 0 || to >= prev.length || from === to) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };
  const makeCover = (idx) => moveImage(idx, 0);

  // ── Edit mode: load the listing and fill the form with it ──────────────────
  const { user } = useAuth();
  const [loadingEdit, setLoadingEdit] = useState(Boolean(editId));
  useEffect(() => {
    if (!editId) return;
    let cancelled = false;
    api.listings.get(editId).then((l) => {
      if (cancelled) return;
      if (!user || l.seller_id !== user.id) {
        toast({ title: t("sl_not_your_listing"), variant: "destructive" });
        setLocation(`/item/${editId}`);
        return;
      }
      setCategory(l.category || "");
      setCity(l.location || "");
      setIsForSale(Boolean(l.is_for_sale));
      setIsForRent(Boolean(l.is_for_rent));
      setSalePrice(l.price ?? "");
      setRentPrice(l.rent_price ?? "");
      setBrand(l.brand || "");
      setEventId(l.event_id ? String(l.event_id) : "");
      if (l.event_id) {
        setEventOptions((prev) => prev.some((e) => e.id === l.event_id) ? prev
          : [...prev, { id: l.event_id, title: l.event_title, starts_on: l.event_starts_on, ends_on: l.event_ends_on }]);
      }
      setDepositAmount(l.deposit_amount ?? "");
      setRentalDuration(l.rental_duration || "");
      setRentalDurationCustom(l.rental_duration_custom || "");
      if (SIZE_OPTIONS.includes(l.size)) setSizeOption(l.size);
      else if (l.size) { setSizeOption("custom"); setSizeCustom(l.size); }
      setHeightRange(l.height_range || "");
      setMeasurements(l.measurements || "");
      setShoeSize(l.shoe_size || "");
      setIncludedItems(Array.isArray(l.included_items) ? l.included_items : []);
      setCondition(l.condition || "");
      setCareInstructions(l.care_instructions || "");
      setDeliveryMethod(l.delivery_method || "pickup");
      setDamagePolicy(l.damage_policy || "");
      setUploadedImages((l.images || []).map((url) => ({ id: url, url, previewUrl: null, status: "done" })));
      reset({ title: l.title || "", description: l.description || "", fandom: l.fandom || "" });
      setLoadingEdit(false);
    }).catch((err) => {
      if (cancelled) return;
      toast({ title: t("couldNotSave"), description: err.message, variant: "destructive" });
      setLocation("/profile");
    });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: load once per listing
  }, [editId]);

  const onPublish = async () => {
    console.debug('[sell:publish] onPublish fired — step=%d | uploadedImages:', step,
      uploadedImages.map(i => ({ id: i.id?.slice(0, 8), status: i.status, url: i.url, previewUrl: i.previewUrl?.slice(0, 40) })));
    // Guard: images are required — this should normally be caught on step 0,
    // but defend here too so the backend rule is never silently bypassed.
    if (uploadedImages.length === 0) {
      setImageError(true);
      toast({ title: t("sl_need_photo"), variant: "destructive" });
      return;
    }
    // Reset stale field errors before revalidating this attempt.
    setListingTypeError(false);
    setPriceErrors({ sale: "", rent: "" });
    setRentalErrors({});

    if (!isForSale && !isForRent) {
      setListingTypeError(true);
      toast({ title: t("sl_need_type"), variant: "destructive" });
      scrollToAndFocus(listingTypeRef);
      return;
    }

    const saleErr = isForSale ? validatePriceValue(salePrice) : "";
    const rentErr = isForRent ? validatePriceValue(rentPrice) : "";
    if (saleErr || rentErr) {
      setPriceErrors({ sale: saleErr, rent: rentErr });
      toast({ title: saleErr || rentErr, variant: "destructive" });
      scrollToAndFocus(saleErr ? salePriceRef : rentPriceRef);
      return;
    }

    // Rental-only required fields. Sale/commission listings (isForRent ===
    // false) never hit this branch, so their flow is completely unaffected.
    if (isForRent) {
      const rErrors = {};
      const depositProblem = priceProblem(depositAmount);
      if (depositProblem) {
        rErrors.deposit = depositProblem === "missing" ? t("sl_err_deposit_missing") : t("sl_err_deposit_invalid");
      }
      if (!rentalDuration) {
        rErrors.duration = t("sl_err_duration_missing");
      } else if (rentalDuration === "custom" && !rentalDurationCustom.trim()) {
        rErrors.duration = t("sl_err_duration_custom");
      }
      if (Object.keys(rErrors).length > 0) {
        setRentalErrors(rErrors);
        toast({ title: rErrors.deposit || rErrors.duration, variant: "destructive" });
        scrollToAndFocus(rErrors.deposit ? depositRef : durationRef);
        return;
      }
    }

    // How the buyer gets the item — required for every listing.
    if (!deliveryMethod) {
      setDeliveryError(true);
      toast({ title: t("sl_err_handover"), variant: "destructive" });
      scrollToAndFocus(deliveryRef);
      return;
    }

    // Broken images are caught at step 0 before the user can advance, so
    // hasBrokenImages here is a defense-in-depth check only.
    if (hasBrokenImages) {
      toast({ title: t("sl_photo_not_saved"), variant: "destructive" });
      return;
    }
    if (!imagesReady) {
      toast({ title: t("sl_wait_photos"), variant: "destructive" });
      return;
    }

    const { title, description, fandom } = getValues();

    // Every image that reached this point passed isValidMediaUrl() at the
    // step-0 gate, so all done images have durable /api/media/ URLs.
    const images = uploadedImages
      .filter(img => img.status === "done")
      .map(img => img.url);
    const finalSize = sizeOption === "custom" ? sizeCustom.trim() : sizeOption;

    setSubmitting(true);
    try {
      const payload = {
        title,
        description,
        fandom: fandom || "",
        brand: brand || "",
        category,
        location: city || "",
        is_for_sale: isForSale,
        is_for_rent: isForRent,
        price:      isForSale ? Number(salePrice) : null,
        rent_price: isForRent ? Number(rentPrice) : null,
        size:       finalSize,
        condition:  isForRent ? condition : "",
        // Rental-specific fields — the backend also ignores/nulls these when
        // is_for_rent is false, this just avoids sending stale values.
        deposit_amount:         isForRent ? Number(depositAmount) : null,
        rental_duration:        isForRent ? rentalDuration : null,
        rental_duration_custom: isForRent && rentalDuration === "custom" ? rentalDurationCustom : "",
        height_range:           isForRent ? heightRange : "",
        measurements:           isForRent ? measurements : "",
        shoe_size:              isForRent ? shoeSize : "",
        included_items:         isForRent ? includedItems : [],
        care_instructions:      isForRent ? careInstructions : "",
        delivery_method:        deliveryMethod,
        damage_policy:          isForRent ? damagePolicy : "",
        event_id:               eventId ? Number(eventId) : null,
        images,
      };
      if (editId) {
        await api.listings.update(editId, payload);
        toast({ title: t("sl_changes_saved") });
        window.dispatchEvent(new Event("kosmeo:listingChanged"));
        setLocation(`/item/${editId}`);
        return;
      }
      const created = await api.listings.create(extra ? { ...payload, extra: true } : payload);
      clearDraft(user?.id);
      if (created?.awaiting_payment) {
        // Hidden until paid: straight to the bank's payment page.
        try {
          await payNow("extra_listing", created.id);
        } catch (err) {
          toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
          setLocation("/profile");
        }
        return;
      }
      setSuccess(true);
      toast({ title: t("listingPublished"), description: t("itemIsLive") });
      window.dispatchEvent(new Event("kosmeo:listingChanged"));
      // Straight to the new listing, so the seller sees it live and can share it.
      setTimeout(() => setLocation(created?.id ? `/item/${created.id}` : "/home"), 1600);
    } catch (err) {
      if (err.message === "listing_limit_reached") {
        toast({ title: t("listingLimitTitle"), description: t("listingLimitBody"), variant: "destructive" });
      } else {
        toast({ title: t("couldNotSave"), description: err.message, variant: "destructive" });
      }
      setSubmitting(false);
    }
  };

  // The chosen category (its icon, colours and name).
  // ── Remember an unfinished new listing on this device (sellDraft.js) ─────
  const [draftRestored, setDraftRestored] = useState(false);
  const [draftChecked, setDraftChecked] = useState(Boolean(editId));
  const draftFields = {
    category, city, isForSale, isForRent, salePrice, rentPrice, brand, depositAmount, rentalDuration,
    rentalDurationCustom, sizeOption, sizeCustom, heightRange, measurements, shoeSize, includedItems,
    condition, careInstructions, deliveryMethod, damagePolicy, eventId,
  };
  const DRAFT_SETTERS = {
    category: setCategory, city: setCity, isForSale: setIsForSale, isForRent: setIsForRent,
    salePrice: setSalePrice, rentPrice: setRentPrice, brand: setBrand, depositAmount: setDepositAmount,
    rentalDuration: setRentalDuration, rentalDurationCustom: setRentalDurationCustom, sizeOption: setSizeOption,
    sizeCustom: setSizeCustom, heightRange: setHeightRange, measurements: setMeasurements, shoeSize: setShoeSize,
    includedItems: setIncludedItems, condition: setCondition, careInstructions: setCareInstructions,
    deliveryMethod: setDeliveryMethod, damagePolicy: setDamagePolicy, eventId: setEventId,
  };
  const [title = "", description = "", fandom = ""] = watch(["title", "description", "fandom"]);
  const doneImages = uploadedImages.filter((img) => img.status === "done" && img.url).map((img) => img.url);

  // Restore once, for a new listing.
  useEffect(() => {
    if (editId || draftChecked || !user?.id) return;
    const d = loadDraft(user.id);
    if (d) {
      for (const [k, set] of Object.entries(DRAFT_SETTERS)) if (k in d) set(d[k]);
      // Coming from an event page wins over the remembered draft's event.
      if (initialEventId) setEventId(String(initialEventId));
      if (Array.isArray(d.images)) setUploadedImages(d.images.map((url) => ({ id: url, url, previewUrl: null, status: "done" })));
      reset({ title: d.title || "", description: d.description || "", fandom: d.fandom || "" });
      setDraftRestored(true);
    }
    setDraftChecked(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: once, when the member is known
  }, [editId, user?.id]);

  // Save shortly after each change (only once there is something worth keeping).
  const draftSnapshot = JSON.stringify({ ...draftFields, title, description, fandom, images: doneImages });
  useEffect(() => {
    if (editId || !draftChecked || success || !user?.id) return;
    const data = JSON.parse(draftSnapshot);
    if (!data.category && !data.images.length && !data.title && !data.description) return;
    const timer = setTimeout(() => saveDraft(user.id, data), 400);
    return () => clearTimeout(timer);
  }, [draftSnapshot, editId, draftChecked, success, user?.id]);

  // "Start over": forget the draft and empty the form.
  const discardDraft = () => {
    clearDraft(user?.id);
    for (const [k, set] of Object.entries(DRAFT_SETTERS)) {
      set(k === "isForSale" ? true : k === "isForRent" ? false : k === "includedItems" ? [] : "");
    }
    setUploadedImages([]);
    reset({ title: "", description: "", fandom: "" });
    setDraftRestored(false);
  };

  const activeCat = CATEGORIES.find(c => c.id === category);

  // Everything the steps and the frame display or call.
  return {
    setLocation, t, step, direction, category, setCategory, city, setCity, isForSale, setIsForSale,
    isForRent, setIsForRent, salePrice, setSalePrice, rentPrice, setRentPrice, brand, setBrand,
    eventId, setEventId, eventOptions,
    depositAmount, setDepositAmount, rentalDuration, setRentalDuration, rentalDurationCustom,
    setRentalDurationCustom, sizeOption, setSizeOption, sizeCustom, setSizeCustom, heightRange,
    setHeightRange, measurements, setMeasurements, shoeSize, setShoeSize, includedItems, condition,
    setCondition, careInstructions, setCareInstructions, deliveryMethod, setDeliveryMethod,
    deliveryError, setDeliveryError, damagePolicy, setDamagePolicy, rentalErrors, setRentalErrors,
    depositRef, durationRef, deliveryRef, RENTAL_DURATION_OPTIONS, SIZE_OPTIONS,
    INCLUDED_ITEM_OPTIONS, CONDITION_OPTIONS, DELIVERY_OPTIONS, toggleIncludedItem, uploadedImages,
    uploadErrors, imageError, uploading, submitting, success, isUploading, priceErrors,
    setPriceErrors, listingTypeError, setListingTypeError, salePriceRef, rentPriceRef,
    listingTypeRef, fileInputRef, register, getValues, errors, STEP_LABELS, goNext, goBack,
    handleFileSelect, removeImage, moveImage, makeCover, onPublish, activeCat, editId, loadingEdit,
    draftRestored, discardDraft,
  };
}
