// A random code for this browser, kept in localStorage. Sent with sign-up and
// login so the admin can see when two accounts were used on the same device
// ("maybe the same person"). It contains nothing about the person or the
// device itself, and the server only stores a scrambled version of it.
const KEY = "kosmeo_device";

export function getDeviceId() {
  try {
    let id = localStorage.getItem(KEY);
    if (!id || !/^[A-Za-z0-9-]{16,64}$/.test(id)) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return undefined; // private mode or storage blocked: simply not sent
  }
}
