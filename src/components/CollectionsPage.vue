<script setup lang="ts">
import {
  FolderHeart,
  Hash,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tags,
  Trash2,
  X,
} from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { readGalleryLocation } from "../../shared/gallery-route";
import { mediaUrl, type Group } from "../../shared/library";
import { expression } from "../../shared/search";
import type { Library } from "../library";
import { useWorkspace } from "../workspace";

type SavedSearch = {
  id: string;
  name: string;
  smart: number;
  href: string;
  version: number;
};

const props = defineProps<{ library: Library }>();
const { api, show, open, run } = useWorkspace();

const groups = ref<Group[]>([]);
const searches = ref<SavedSearch[]>([]);
const loading = ref(false);

const filterQuery = ref("");
const createKind = ref<Group["kind"]>("collection");
const createName = ref("");

async function loadAll() {
  if (!props.library.libraryId.value) return;
  loading.value = true;
  try {
    const [groupRows, searchRows] = await Promise.all([
      api<Group[]>("groups"),
      api<SavedSearch[]>("searches"),
    ]);
    groups.value = groupRows;
    searches.value = searchRows;
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.library.libraryId.value,
  (id) => {
    if (id) void loadAll();
  },
  { immediate: true },
);

const collections = computed(() => {
  const q = filterQuery.value.trim().toLowerCase();
  return groups.value.filter(
    (g) => g.kind === "collection" && (!q || g.name.toLowerCase().includes(q)),
  );
});

const tags = computed(() => {
  const q = filterQuery.value.trim().toLowerCase();
  return groups.value.filter((g) => g.kind === "tag" && (!q || g.name.toLowerCase().includes(q)));
});

const filteredSearches = computed(() => {
  const q = filterQuery.value.trim().toLowerCase();
  return searches.value.filter((s) => !q || s.name.toLowerCase().includes(q));
});

function createGroup() {
  const trimmed = createName.value.trim();
  if (!trimmed) return;
  void run(async () => {
    await api("create", { name: trimmed, kind: createKind.value });
    createName.value = "";
    await loadAll();
  });
}

function renameGroup(g: Group) {
  const next = prompt(`Rename ${g.kind}`, g.name);
  if (!next || next.trim() === g.name) return;
  void run(async () => {
    await api("rename", { group: g.id, name: next.trim(), kind: g.kind });
    await loadAll();
  });
}

function deleteGroup(g: Group) {
  if (
    !confirm(
      `Remove ${g.kind} “${g.name}” (${g.count} ${g.count === 1 ? "membership" : "memberships"})? Original files stay untouched on disk.`,
    )
  )
    return;
  void run(async () => {
    await api("delete", { group: g.id });
    await loadAll();
  });
}

function openGroup(g: Group) {
  show({ prompt: "", facets: {}, [g.kind]: [g.id] }, "");
}

function openRating(stars: number) {
  show({ prompt: "", facets: {}, rating: [String(stars)] }, "");
}

function describeSearch(s: SavedSearch) {
  try {
    const loc = readGalleryLocation(new URL(s.href, location.origin));
    const parts: string[] = [];
    if (loc.folder) parts.push(`Folder: ${loc.folder}`);
    const expr = expression(loc.filters);
    if (expr) parts.push(expr);
    if (loc.filters.favorite) parts.push("Favorites");
    return parts.join(" · ") || "Entire library";
  } catch {
    return s.href;
  }
}

function openSavedSearch(s: SavedSearch) {
  const loc = readGalleryLocation(new URL(s.href, location.origin));
  show(loc.filters, loc.folder, loc.view);
}

function renameSavedSearch(s: SavedSearch) {
  const next = prompt("Rename saved search", s.name);
  if (!next || next.trim() === s.name) return;
  void run(async () => {
    await api("saveSearch", {
      key: s.id,
      name: next.trim(),
      smart: Boolean(s.smart),
      href: s.href,
    });
    await loadAll();
  });
}

function deleteSavedSearch(s: SavedSearch) {
  if (!confirm(`Delete saved ${s.smart ? "smart collection" : "search"} “${s.name}”?`)) return;
  void run(async () => {
    await api("removeSearch", { key: s.id });
    await loadAll();
  });
}
</script>

<template>
  <section class="collections-page" aria-label="Collections, smart searches, tags and ratings">
    <div class="model-toolbar">
      <div class="model-search-box">
        <Search :size="15" class="model-search-icon" aria-hidden="true" />
        <input
          v-model="filterQuery"
          type="search"
          placeholder="Filter collections, smart searches or tags…"
          aria-label="Filter collections and tags"
        />
        <button
          v-if="filterQuery"
          type="button"
          class="btn btn-ghost btn-xs btn-square model-search-clear"
          aria-label="Clear filter"
          @click="filterQuery = ''"
        >
          <X :size="14" />
        </button>
      </div>

      <form class="collections-create-form" @submit.prevent="createGroup">
        <select v-model="createKind" class="model-select" aria-label="New group type">
          <option value="collection">Collection</option>
          <option value="tag">Tag</option>
        </select>
        <input
          v-model="createName"
          class="collections-create-input"
          placeholder="New name…"
          aria-label="New collection or tag name"
          maxlength="80"
          required
        />
        <button type="submit" class="btn btn-primary btn-sm">
          <Plus :size="14" aria-hidden="true" /> Create
        </button>
      </form>

      <button type="button" class="btn btn-sm" @click="open('Advanced search')">
        <SlidersHorizontal :size="14" aria-hidden="true" /> New smart collection
      </button>
    </div>

    <section class="collections-section" aria-label="Browse by rating">
      <div class="collections-section-head">
        <h2>Ratings</h2>
        <span>Browse rated media across the library</span>
      </div>
      <div class="rating-strip">
        <button
          v-for="stars in [5, 4, 3, 2, 1, 0]"
          :key="stars"
          type="button"
          class="rating-card"
          @click="openRating(stars)"
        >
          <Star
            :size="15"
            :fill="stars > 0 ? 'currentColor' : 'none'"
            :class="{ 'is-filled': stars > 0 }"
            aria-hidden="true"
          />
          <span>{{ stars > 0 ? `${stars} ${stars === 1 ? "star" : "stars"}` : "Unrated" }}</span>
        </button>
      </div>
    </section>

    <div v-if="loading && !groups.length && !searches.length" class="notice" role="status">
      <span class="loading loading-spinner loading-sm" aria-hidden="true"></span>
      Loading collections…
    </div>

    <template v-else>
      <section class="collections-section" aria-label="Collections and smart collections">
        <div class="collections-section-head">
          <h2>Collections &amp; smart searches</h2>
          <span>
            {{ collections.length + filteredSearches.length }}
            {{ collections.length + filteredSearches.length === 1 ? "entry" : "entries" }}
          </span>
        </div>

        <div v-if="!collections.length && !filteredSearches.length" class="notice">
          <FolderHeart :size="26" />
          <h2>No collections yet</h2>
          <p>
            Create a manual collection above (then assign selected tiles in the gallery), or save a
            rule-based smart collection with the query builder.
          </p>
        </div>

        <div v-else class="prompt-card-grid">
          <article v-for="col in collections" :key="col.id" class="prompt-card">
            <button
              type="button"
              class="prompt-card-main"
              :aria-label="`Open collection ${col.name}`"
              @click="openGroup(col)"
            >
              <div class="prompt-card-cover">
                <img
                  v-if="col.cover"
                  :src="mediaUrl('thumbnail', col.cover)"
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
                <div v-else class="model-card-placeholder" aria-hidden="true">
                  <FolderHeart :size="26" />
                  <span>Empty collection</span>
                </div>
                <div class="model-card-badges-top">
                  <span class="model-badge">Collection</span>
                </div>
              </div>
              <div class="prompt-card-body">
                <div class="prompt-card-title-row">
                  <strong class="prompt-card-title" :title="col.name">{{ col.name }}</strong>
                  <span class="prompt-card-date">
                    {{ col.count.toLocaleString() }} {{ col.count === 1 ? "item" : "items" }}
                  </span>
                </div>
              </div>
            </button>
            <div class="prompt-card-footer">
              <button type="button" class="btn btn-ghost btn-xs" @click.stop="renameGroup(col)">
                <Pencil :size="12" aria-hidden="true" /> Rename
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-xs text-error"
                @click.stop="deleteGroup(col)"
              >
                <Trash2 :size="12" aria-hidden="true" /> Delete
              </button>
            </div>
          </article>

          <article v-for="s in filteredSearches" :key="s.id" class="prompt-card">
            <button
              type="button"
              class="prompt-card-main"
              :aria-label="`Open ${s.smart ? 'smart collection' : 'saved search'} ${s.name}`"
              @click="openSavedSearch(s)"
            >
              <div class="prompt-card-cover is-smart-cover">
                <div class="model-card-placeholder" aria-hidden="true">
                  <Sparkles :size="26" />
                  <span>{{ s.smart ? "Live rule query" : "Saved search" }}</span>
                </div>
                <div class="model-card-badges-top">
                  <span class="model-badge" :class="{ 'is-arch': s.smart }">
                    {{ s.smart ? "Smart collection" : "Saved search" }}
                  </span>
                </div>
              </div>
              <div class="prompt-card-body">
                <div class="prompt-card-title-row">
                  <strong class="prompt-card-title" :title="s.name">{{ s.name }}</strong>
                </div>
                <p class="prompt-card-snippet is-notes font-mono">{{ describeSearch(s) }}</p>
              </div>
            </button>
            <div class="prompt-card-footer">
              <button type="button" class="btn btn-ghost btn-xs" @click.stop="renameSavedSearch(s)">
                <Pencil :size="12" aria-hidden="true" /> Rename
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-xs text-error"
                @click.stop="deleteSavedSearch(s)"
              >
                <Trash2 :size="12" aria-hidden="true" /> Delete
              </button>
            </div>
          </article>
        </div>
      </section>

      <section class="collections-section" aria-label="Tags">
        <div class="collections-section-head">
          <h2>Tags</h2>
          <span>{{ tags.length }} {{ tags.length === 1 ? "tag" : "tags" }}</span>
        </div>

        <div v-if="!tags.length" class="notice">
          <Tags :size="26" />
          <h2>No tags created yet</h2>
          <p>Choose <strong>Tag</strong> in the toolbar above to create reusable media tags.</p>
        </div>

        <div v-else class="tags-card-grid">
          <div v-for="t in tags" :key="t.id" class="tag-card">
            <button
              type="button"
              class="tag-card-main"
              :aria-label="`Filter gallery by tag ${t.name}`"
              @click="openGroup(t)"
            >
              <img
                v-if="t.cover"
                :src="mediaUrl('thumbnail', t.cover)"
                alt=""
                loading="lazy"
                class="tag-card-thumb"
              />
              <span v-else class="tag-card-icon"><Hash :size="15" aria-hidden="true" /></span>
              <span class="tag-card-label">
                <strong :title="t.name">{{ t.name }}</strong>
                <small>{{ t.count.toLocaleString() }} {{ t.count === 1 ? "item" : "items" }}</small>
              </span>
            </button>
            <div class="tag-card-actions">
              <button
                type="button"
                class="btn btn-ghost btn-xs btn-square"
                :aria-label="`Rename tag ${t.name}`"
                title="Rename tag"
                @click="renameGroup(t)"
              >
                <Pencil :size="12" />
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-xs btn-square text-error"
                :aria-label="`Delete tag ${t.name}`"
                title="Delete tag"
                @click="deleteGroup(t)"
              >
                <Trash2 :size="12" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </template>
  </section>
</template>
