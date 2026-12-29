export const ZEN_LOAD_FAILED_TEXT = "Zen couldn't load. Check your connection, then reload the page.";

export async function openMode<T>(
  load: () => Promise<T>,
  start: (mod: T) => void,
  onFail: () => void,
): Promise<void> {
  let mod: T;
  try {
    mod = await load();
  } catch (error) {
    console.error(error);
    onFail();
    return;
  }
  start(mod);
}
