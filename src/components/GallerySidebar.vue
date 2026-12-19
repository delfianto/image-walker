<script setup lang="ts">
import {
  BookOpen,
  Boxes,
  ChartColumn,
  ChevronRight,
  Copy,
  FolderClosed,
  FolderOpen,
  History,
  Images,
  PanelLeft,
  Search,
  Tags,
  X,
} from "@lucide/vue";
import { computed, ref, shallowRef, watch } from "vue";
import type { Folder, FolderTreeNode, GalleryItem, LibraryView } from "../../shared/library";
import { gridWindow } from "../tile-window";
import { displaySettings } from "../display";
import { useNavigation } from "../navigation";
import { useWorkspace } from "../workspace";
import LibrarySwitcher from "./LibrarySwitcher.vue";
import ThemeToggle from "./ThemeToggle.vue";

const props = defineProps<{
  scannedAt: number;
  rootFolders: Folder[];
  selected: ReadonlyMap<string, GalleryItem>;
}>();

const { collapsed } = displaySettings();
const { id: libraryId, api, lastMediaView } = useWorkspace();
const { route, folderHref, followFolder, navigate } = useNavigation();

const isGallery = computed(
  () =>
    route.value.view === "folders" || route.value.view === "walk" || route.value.view === "wall",
);

const targetGalleryView = computed(() =>
  isGallery.value ? route.value.view : lastMediaView.value,
);

const navGroups: ReadonlyArray<{
  heading: string;
  items: ReadonlyArray<{
    key: string;
    label: string;
    icon: typeof Images;
    active: () => boolean;
    go: () => void;
  }>;
}> = [
  {
    heading: "Browse",
    items: [
      {
        key: "gallery",
        label: "Gallery",
        icon: Images,
        active: () => isGallery.value,
        go: () => navigate(route.value.folder, targetGalleryView.value),
      },
      {
        key: "collections",
        label: "Collections",
        icon: Tags,
        active: () => route.value.view === ("collections" as LibraryView),
        go: () => navigate(route.value.folder, "collections"),
      },
      {
        key: "history",
        label: "Recently viewed",
        icon: History,
        active: () => route.value.view === "history",
        go: () => navigate(route.value.folder, "history"),
      },
    ],
  },
  {
    heading: "Studio",
    items: [
      {
        key: "models",
        label: "Models",
        icon: Boxes,
        active: () => route.value.view === "models",
        go: () => navigate(route.value.folder, "models"),
      },
      {
        key: "prompts",
        label: "Prompts",
        icon: BookOpen,
        active: () => route.value.view === "prompts",
        go: () => navigate(route.value.folder, "prompts"),
      },
    ],
  },
  {
    heading: "Insights",
    items: [
      {
        key: "duplicates",
        label: "Duplicates",
        icon: Copy,
        active: () => route.value.view === "duplicates",
        go: () => navigate(route.value.folder, "duplicates"),
      },
      {
        key: "analytics",
        label: "Analytics",
        icon: ChartColumn,
        active: () => route.value.view === ("analytics" as LibraryView),
        go: () => navigate(route.value.folder, "analytics"),
      },
    ],
  },
];

// Expandable Directory Tree
const treeNodes = shallowRef<FolderTreeNode[]>([]);
const expanded = ref<Set<string>>(new Set());
const folderQuery = ref("");

watch(
  [libraryId, () => props.scannedAt],
  ([id], previous, cleanup) => {
    if (previous?.[0] !== id) treeNodes.value = [];
    if (!id) return;
    const task = new AbortController();
    cleanup(() => task.abort());
    void api<FolderTreeNode[]>("folderTree", {}, task.signal)
      .then((nodes) => {
        if (!task.signal.aborted) treeNodes.value = nodes;
      })
      .catch(() => {
        // Keep the last tree or fall back to root folder cards.
      });
  },
  { immediate: true },
);

// Auto-expand ancestor folders whenever route.folder points inside a nested path
watch(
  () => route.value.folder,
  (current) => {
    if (!current) return;
    const parts = current.split("/").filter(Boolean);
    if (parts.length <= 1) return;
    const next = new Set(expanded.value);
    let changed = false;
    for (let i = 1; i < parts.length; i++) {
      const ancestor = parts.slice(0, i).join("/");
      if (!next.has(ancestor)) {
        next.add(ancestor);
        changed = true;
      }
    }
    if (changed) expanded.value = next;
  },
  { immediate: true },
);

const effectiveNodes = computed<FolderTreeNode[]>(() => {
  if (treeNodes.value.length) return treeNodes.value;
  return props.rootFolders.map((f) => ({
    path: f.path,
    name: f.name,
    parent: "",
    count: f.count,
  }));
});

const childrenByParent = computed(() => {
  const map = new Map<string, FolderTreeNode[]>();
  for (const node of effectiveNodes.value) {
    const list = map.get(node.parent);
    if (list) list.push(node);
    else map.set(node.parent, [node]);
  }
  return map;
});

function toggleExpand(path: string) {
  const next = new Set(expanded.value);
  if (next.has(path)) next.delete(path);
  else next.add(path);
  expanded.value = next;
}

function selectFolder(event: MouseEvent, node: FolderTreeNode, hasChildren: boolean) {
  if (hasChildren && !expanded.value.has(node.path)) {
    const next = new Set(expanded.value);
    next.add(node.path);
    expanded.value = next;
  }
  followFolder(event, node.path, targetGalleryView.value);
}

interface VisibleTreeRow {
  node: FolderTreeNode;
  depth: number;
  hasChildren: boolean;
  isExpanded: boolean;
}

const visibleTree = computed<VisibleTreeRow[]>(() => {
  const q = folderQuery.value.trim().toLowerCase();
  const map = childrenByParent.value;

  if (q) {
    return effectiveNodes.value
      .filter((n) => n.path.toLowerCase().includes(q) || n.name.toLowerCase().includes(q))
      .slice(0, 80)
      .map((node) => ({
        node,
        depth: 0,
        hasChildren: (map.get(node.path)?.length ?? 0) > 0,
        isExpanded: false,
      }));
  }

  const rows: VisibleTreeRow[] = [];
  const openSet = expanded.value;

  function walk(parent: string, depth: number) {
    const children = map.get(parent);
    if (!children) return;
    for (const node of children) {
      const hasChildren = (map.get(node.path)?.length ?? 0) > 0;
      const isExpanded = hasChildren && openSet.has(node.path);
      rows.push({ node, depth, hasChildren, isExpanded });
      if (isExpanded) walk(node.path, depth + 1);
    }
  }

  walk("", 0);
  return rows;
});

const tree = ref<HTMLElement>();
const treeTop = ref(0),
  treeHeight = ref(0),
  rowHeight = ref(32);
const treeFocus = ref<number>();
function measureTree() {
  if (!tree.value) return;
  treeTop.value = tree.value.scrollTop;
  treeHeight.value = tree.value.clientHeight;
  rowHeight.value = 1.97 * parseFloat(getComputedStyle(document.documentElement).fontSize);
}
watch(
  tree,
  (element, _, cleanup) => {
    if (!element) return;
    const observer = new ResizeObserver(measureTree);
    observer.observe(element);
    cleanup(() => observer.disconnect());
    measureTree();
  },
  { flush: "post" },
);
watch(folderQuery, () => {
  if (tree.value) tree.value.scrollTop = 0;
  treeTop.value = 0;
});
const treeWindow = computed(() => {
  const rows = visibleTree.value;
  const indices = gridWindow(
    rows.length,
    1,
    rowHeight.value,
    treeTop.value - 200,
    treeTop.value + treeHeight.value + 200,
  );
  if (
    treeFocus.value !== undefined &&
    treeFocus.value < rows.length &&
    !indices.includes(treeFocus.value)
  ) {
    indices.push(treeFocus.value);
    indices.sort((a, b) => a - b);
  }
  return indices.map((index) => ({ index, row: rows[index] }));
});
</script>

<template>
  <aside class="sidebar" aria-label="Application sidebar">
    <a
      class="brand"
      :href="folderHref('', 'folders', { prompt: '', facets: {} })"
      aria-label="Image Walker home"
      title="Image Walker home"
      @click="followFolder($event, '', 'folders', { prompt: '', facets: {} })"
    >
      <span class="brand-mark"><Images :size="17" :stroke-width="1.9" /></span>
      <span class="brand-name">Image Walker</span>
    </a>

    <LibrarySwitcher />

    <nav class="sidebar-nav" aria-label="Primary navigation">
      <div v-for="group in navGroups" :key="group.heading" class="nav-section">
        <span class="nav-section-title">{{ group.heading }}</span>
        <div class="view-toggle">
          <button
            v-for="item in group.items"
            :key="item.key"
            type="button"
            :aria-label="item.label"
            :title="item.label"
            :aria-pressed="item.active()"
            @click="item.go()"
          >
            <component :is="item.icon" :size="17" aria-hidden="true" />
            <span class="view-label">{{ item.label }}</span>
          </button>
        </div>
      </div>
    </nav>

    <nav v-if="effectiveNodes.length" class="folder-nav" aria-label="Library folders">
      <div class="folder-nav-head">
        <span class="nav-section-title">Folders</span>
        <button
          v-if="expanded.size > 0 && !folderQuery"
          type="button"
          class="folder-collapse-all"
          title="Collapse expanded folders"
          @click="expanded = new Set()"
        >
          Collapse
        </button>
      </div>

      <div v-if="effectiveNodes.length > 12" class="folder-tree-filter">
        <Search :size="12" class="folder-filter-icon" aria-hidden="true" />
        <input
          v-model="folderQuery"
          type="search"
          placeholder="Jump to folder…"
          aria-label="Jump to folder"
        />
        <button
          v-if="folderQuery"
          type="button"
          class="folder-filter-clear"
          aria-label="Clear folder filter"
          @click="folderQuery = ''"
        >
          <X :size="12" />
        </button>
      </div>

      <a
        v-if="!folderQuery"
        class="sidebar-root"
        :href="folderHref('', targetGalleryView)"
        :aria-current="isGallery && !route.folder ? 'page' : undefined"
        @click="followFolder($event, '', targetGalleryView)"
      >
        <Images :size="15" /> <span>All folders</span>
      </a>

      <ul
        ref="tree"
        class="folder-tree-list"
        :style="{ '--tree-height': visibleTree.length * rowHeight + 'px' }"
        @scroll.passive="treeTop = ($event.target as HTMLElement).scrollTop"
      >
        <li
          v-for="{ index, row } in treeWindow"
          @focusin="treeFocus = index"
          @focusout="treeFocus = undefined"
          :aria-posinset="index + 1"
          :aria-setsize="visibleTree.length"
          :key="row.node.path"
          class="folder-tree-row"
          :style="{ '--tree-depth': row.depth, top: index * rowHeight + 'px' }"
        >
          <button
            v-if="row.hasChildren && !folderQuery"
            type="button"
            class="tree-twisty"
            :aria-expanded="row.isExpanded"
            :aria-label="`${row.isExpanded ? 'Collapse' : 'Expand'} ${row.node.name}`"
            @click.stop="toggleExpand(row.node.path)"
          >
            <ChevronRight :size="13" :class="{ 'is-open': row.isExpanded }" />
          </button>
          <span v-else class="tree-twisty-spacer" aria-hidden="true"></span>

          <a
            class="sidebar-folder"
            :href="folderHref(row.node.path, targetGalleryView)"
            :aria-current="route.folder === row.node.path ? 'page' : undefined"
            :data-active="route.folder.startsWith(row.node.path + '/')"
            :title="`${row.node.path} (${row.node.count.toLocaleString()})`"
            @click="selectFolder($event, row.node, row.hasChildren)"
          >
            <FolderOpen
              v-if="row.isExpanded || route.folder === row.node.path"
              :size="15"
              aria-hidden="true"
            />
            <FolderClosed v-else :size="15" aria-hidden="true" />
            <span class="tree-folder-name">{{ folderQuery ? row.node.path : row.node.name }}</span>
            <span class="tree-folder-count">{{ row.node.count.toLocaleString() }}</span>
          </a>
        </li>
      </ul>
    </nav>

    <div class="sidebar-footer">
      <button
        type="button"
        class="theme-toggle collapse-button"
        :aria-label="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
        :title="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
        @click="collapsed = !collapsed"
      >
        <PanelLeft :size="17" /><span>Collapse sidebar</span>
      </button>
      <ThemeToggle />
    </div>
  </aside>
</template>
