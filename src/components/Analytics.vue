<script setup lang="ts">
import { ref, onMounted } from "vue";
import { useWorkspace } from "../workspace";
import { galleryHref } from "../../shared/gallery-route";
const { route, api, show, run } = useWorkspace();
type Summary = {
  coverage: { total: number; processed: number; recognized: number; failed: number };
  sections: { name: string; known: number; rows: { label: string; amount: number }[] }[];
};
const result = ref<Summary>();
function load() {
  void run(async () => {
    result.value = await api("analytics", { href: galleryHref(route.value) });
  });
}
onMounted(load);
</script>
<template>
  <div class="tool-row">
    {{ route.folder || "Library" }} · Active filters
    <button class="btn btn-sm" @click="load">Refresh counts</button>
  </div>
  <template v-if="result">
    <p v-if="!result.coverage.total">No matching media. Clear filters or add media.</p>
    <template v-else>
      <p>
        {{ result.coverage.processed }} of {{ result.coverage.total }} processed ·
        {{ result.coverage.recognized }} with metadata · {{ result.coverage.failed }} failed. Model
        totals exclude album-only references. Each file can appear in several categories. Up to 30
        values per table.
      </p>
      <p v-if="result.coverage.processed < result.coverage.total">
        Index coverage is incomplete. Refresh counts after indexing.
      </p>
      <table v-for="section in result.sections" :key="section.name">
        <caption>
          {{ section.name }}
          ·
          {{ result.coverage.total - section.known }}
          unrecorded
        </caption>
        <thead>
          <tr>
            <th>Value</th>
            <th>Files</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in section.rows" :key="row.label">
            <td>
              <button
                class="link"
                @click="
                  show({
                    ...route.filters,
                    bucket: [...(route.filters.bucket ?? []), section.name + ' · ' + row.label],
                  })
                "
              >
                {{ row.label }}
              </button>
            </td>
            <td>
              <meter :min="0" :max="result.coverage.total" :value="row.amount" aria-hidden="true" />
              {{ row.amount }} / {{ result.coverage.total }}
            </td>
          </tr>
        </tbody>
      </table>
    </template>
  </template>
</template>
<style scoped>
table {
  table-layout: fixed;
  width: 100%;
  text-align: left;
}
caption {
  font-weight: 650;
  text-align: left;
  padding-block: 0.4rem;
}
td,
th {
  border-top: 1px solid var(--line);
  padding: 0.3rem;
  text-align: left;
}
meter {
  width: 45%;
  accent-color: var(--color-primary);
}
button {
  text-align: left;
}
</style>
