<script setup lang="ts">
import {
  FolderClosed,
  Folders,
  Images,
  Heart,
  ChartColumn,
  Copy,
  History,
  BookOpen,
  Boxes,
  Search,
  Tags,
  PanelLeft,
  LayoutGrid,
  Layers2,
} from "@lucide/vue";
import type { Folder, GalleryItem } from "../../shared/library";
import { displaySettings } from "../display";
import { useWorkspace } from "../workspace";
import { useNavigation } from "../navigation";
import LibrarySwitcher from "./LibrarySwitcher.vue";
import ThemeToggle from "./ThemeToggle.vue";

defineProps<{ rootFolders: Folder[]; selected: ReadonlyMap<string, GalleryItem> }>();
const { collapsed } = displaySettings();
const { open } = useWorkspace();
const { route, folderHref, followFolder, navigate, toggleFavorites } = useNavigation();

const views = [
  { value: "folders", label: "Folders", icon: Folders },
  { value: "walk", label: "Feed", icon: Layers2 },
  { value: "wall", label: "Wall", icon: LayoutGrid },
] as const;

const tools = [
  { label: "Advanced search", icon: Search },
  { label: "Models", icon: Boxes },
  { label: "Prompts", icon: BookOpen },
  { label: "Recently viewed", icon: History },
  { label: "Duplicates", icon: Copy },
  { label: "Analytics", icon: ChartColumn },
];
</script>

<template>
  <aside class="sidebar" aria-label="Gallery sidebar">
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
    <div class="view-toggle" role="group" aria-label="Library view">
      <button
        v-for="view in views"
        :key="view.value"
        type="button"
        :aria-label="view.label"
        :title="view.label"
        :aria-pressed="route.view === view.value"
        @click="navigate(route.folder, view.value)"
      >
        <component :is="view.icon" :size="17" aria-hidden="true" />
        <span class="view-label">{{ view.label }}</span>
      </button>
      <button
        aria-label="Favorites"
        title="Favorites"
        :aria-pressed="!!route.filters.favorite"
        @click="toggleFavorites"
      >
        <Heart :size="17" /><span class="view-label">Favorites</span>
      </button>
      <button
        aria-label="Organize"
        title="Tags, ratings and collections"
        @click="open('Organize', [...selected.values()])"
      >
        <Tags :size="17" /><span class="view-label">Organize</span>
      </button>
      <button
        v-for="tool in tools"
        :key="tool.label"
        :aria-label="tool.label"
        :title="tool.label"
        @click="open(tool.label)"
      >
        <component :is="tool.icon" :size="17" /><span class="view-label">{{ tool.label }}</span>
      </button>
    </div>

    <nav v-if="rootFolders.length" class="folder-nav" aria-label="Library folders">
      <a
        class="sidebar-root"
        :href="folderHref('', 'folders')"
        :aria-current="!route.folder ? 'page' : undefined"
        @click="followFolder($event, '', 'folders')"
      >
        <Images :size="17" /> All folders
      </a>
      <ul>
        <li v-for="folder in rootFolders" :key="folder.path">
          <a
            class="sidebar-folder"
            :href="folderHref(folder.path, 'folders')"
            :aria-current="route.folder === folder.path ? 'page' : undefined"
            :data-active="route.folder.startsWith(folder.path + '/')"
            :title="folder.name"
            @click="followFolder($event, folder.path, 'folders')"
          >
            <FolderClosed :size="16" /> <span>{{ folder.name }}</span>
          </a>
        </li>
      </ul>
    </nav>

    <div class="sidebar-footer">
      <button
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
