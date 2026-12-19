import { onMounted, onUnmounted, ref, watch } from "vue";

// One measurement probe and one viewport per grid, regardless of how many
// folder groups it contains. Read layout at most once per scroll frame.
export function useGridViewport() {
  const grid = ref<HTMLElement>(),
    probe = ref<HTMLElement>();
  const top = ref(0),
    bottom = ref(0),
    columns = ref(1),
    stride = ref(0),
    gap = ref(0),
    pixels = ref(0),
    width = ref(0),
    rem = ref(16);
  let frame = 0;
  function viewport() {
    if (!grid.value) return;
    const y = grid.value.getBoundingClientRect().top;
    const buffer = Math.min(650, Math.max(320, innerHeight * 0.6));
    // Round outwards so tiny scrolls do not rerender every card.
    top.value = Math.floor((-y - buffer) / 64) * 64;
    bottom.value = Math.ceil((innerHeight - y + buffer) / 64) * 64;
  }
  function schedule() {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        viewport();
      });
  }
  function measure() {
    const el = grid.value;
    if (!el) return;
    const css = getComputedStyle(el);
    rem.value = parseFloat(getComputedStyle(document.documentElement).fontSize);
    width.value = el.getBoundingClientRect().width;
    if (probe.value) {
      columns.value = css.gridTemplateColumns.split(" ").length;
      gap.value = parseFloat(css.rowGap) || 0;
      const rect = probe.value.getBoundingClientRect();
      stride.value = rect.height + gap.value;
      pixels.value = Math.ceil(rect.width * devicePixelRatio);
    }
    viewport();
  }
  let observer: ResizeObserver;
  onMounted(() => {
    observer = new ResizeObserver(measure);
    observer.observe(grid.value!);
    if (probe.value) observer.observe(probe.value);
    if (grid.value?.parentElement) observer.observe(grid.value.parentElement);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", measure);
    measure();
  });
  watch(
    probe,
    (el, previous) => {
      if (previous) observer?.unobserve(previous);
      if (el) observer?.observe(el);
      measure();
    },
    { flush: "post" },
  );
  onUnmounted(() => {
    observer?.disconnect();
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", measure);
  });
  function position(index: number) {
    return {
      gridColumn: String(1 + (index % columns.value)),
      gridRow: "1",
      transform: `translateY(${Math.floor(index / columns.value) * stride.value}px)`,
    };
  }
  return { grid, probe, top, bottom, columns, stride, gap, pixels, width, rem, measure, position };
}
