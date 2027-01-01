import { ref, watch } from "vue";
export function preference<T extends number | string | boolean>(
  key: string,
  initial: T,
  valid: (value: T) => boolean = () => true,
) {
  const value = ref(initial);
  try {
    const stored = JSON.parse(localStorage.getItem("slidebox." + key) ?? "null");
    if (typeof stored === typeof initial && valid(stored)) value.value = stored;
  } catch {
    /* Storage may be disabled. */
  }
  watch(value, (next) => {
    try {
      localStorage.setItem("slidebox." + key, JSON.stringify(next));
    } catch {
      /* Session only. */
    }
  });
  return value;
}
