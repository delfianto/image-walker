<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import type { Group } from "../../shared/library";
import { mediaUrl } from "../../shared/library";
import { useWorkspace } from "../workspace";
const { targets, api, route, show, run, refresh } = useWorkspace();
const groups = ref<Group[]>([]);
const name = ref("");
const kind = ref<Group["kind"]>("collection");
const filters = computed(() => route.value.filters);
const message = ref("");
const ratings = computed(() => new Set(targets.value.map((item) => item.rating ?? 0)));
async function load() {
  groups.value = await api<Group[]>("groups");
}
onMounted(() => run(load));
function manage(action: string, g?: Group) {
  const value = action === "rename" ? prompt("New name", g?.name) : name.value;
  if (
    value === null ||
    (action === "delete" &&
      !confirm(`Remove “${g?.name}” and its ${g?.count} memberships? Files will stay on disk.`))
  )
    return;
  void run(async () => {
    await api(action, { group: g?.id, name: value, kind: g?.kind ?? kind.value });
    name.value = "";
    await load();
    if (g && action === "delete") {
      for (const item of targets.value) item.groups = item.groups?.filter((id) => id !== g.id);
    }
    if (g && filters.value[g.kind]?.includes(g.id)) refresh();
  });
}
function apply(action: string, group?: string, stars?: number) {
  void run(async () => {
    let saved = 0;
    message.value = "";
    for (let offset = 0; offset < targets.value.length; offset += 100) {
      const batch = targets.value.slice(offset, offset + 100);
      await api(action, {
        items: batch.map(({ path, revision }) => ({ path, revision })),
        group,
        stars,
      });
      for (const item of batch) {
        if (action === "rate") item.rating = stars || null;
        else if (group) {
          const ids = new Set(item.groups);
          if (action === "add") ids.add(group);
          else ids.delete(group);
          item.groups = [...ids];
        }
      }
      saved += batch.length;
      message.value = `Updated ${saved} of ${targets.value.length}.`;
    }
    await load();
    if (
      filters.value.rating ||
      filters.value.rules?.some((r) => r.field === "rating") ||
      filters.value.tag ||
      filters.value.collection
    )
      refresh();
  });
}
function filter(key: Group["kind"] | "rating", value: string, all = false) {
  const old = filters.value[key] ?? [];
  show(
    {
      ...filters.value,
      [key]:
        !all && old.includes(value)
          ? old.filter((v) => v !== value)
          : [...new Set([...old, value])],
    },
    all ? "" : route.value.folder,
  );
}
</script>
<template>
  <p>
    {{ targets.length ? targets.length + " selected · " : ""
    }}{{ route.folder || "Entire library" }} · Shared with this library
  </p>
  <p role="status" v-if="message">{{ message }}</p>
  <h3>{{ targets.length ? "Rate selection" : "Filter by rating" }}</h3>
  <div class="tool-row">
    <button
      v-for="n in [1, 2, 3, 4, 5, 0]"
      :key="n"
      class="btn btn-sm"
      :aria-pressed="targets.length ? ratings.has(n) : !!filters.rating?.includes(String(n))"
      @click="targets.length ? apply('rate', undefined, n) : filter('rating', String(n))"
    >
      {{ n ? n + " ★" : targets.length ? "Clear rating" : "Unrated" }}
    </button>
    <span v-if="ratings.size > 1">Mixed ratings</span>
  </div>
  <h3>Tags and collections</h3>
  <form class="tool-row" @submit.prevent="manage('create')">
    <select v-model="kind" aria-label="Group type">
      <option value="collection">Collection</option>
      <option value="tag">Tag</option>
    </select>
    <input
      v-model="name"
      placeholder="New name"
      aria-label="New name"
      required
      maxlength="80"
    /><button class="btn btn-primary btn-sm">Create</button>
  </form>
  <p v-if="!groups.length">Create a collection or tag, then select media to add it.</p>
  <div v-for="g in groups" :key="g.id" class="tool-row record">
    <img v-if="g.cover" :src="mediaUrl('thumbnail', g.cover)" alt="" loading="lazy" />
    <button
      class="btn btn-sm"
      :aria-pressed="!!filters[g.kind]?.includes(g.id)"
      @click="filter(g.kind, g.id)"
    >
      {{ g.name }} · {{ g.count }}
    </button>
    <span>{{ g.kind }}</span>
    <button v-if="route.folder" class="btn btn-xs" @click="filter(g.kind, g.id, true)">
      Entire library
    </button>
    <template v-if="targets.length">
      <span
        >{{ targets.filter((t) => t.groups?.includes(g.id)).length }} /
        {{ targets.length }} assigned</span
      >
      <button class="btn btn-sm" @click="apply('add', g.id)">Add to {{ g.kind }}</button>
      <button class="btn btn-sm" @click="apply('remove', g.id)">Remove from {{ g.kind }}</button>
    </template>
    <button class="btn btn-xs btn-ghost" @click="manage('rename', g)">Rename</button>
    <button class="btn btn-xs btn-ghost text-error" @click="manage('delete', g)">Delete</button>
  </div>
</template>
