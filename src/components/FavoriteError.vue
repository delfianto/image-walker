<script setup lang="ts">
import { useFavorites } from "../favorites";
const { failure, retry } = useFavorites();
</script>
<template>
  <div role="alert" class="favorite-error" v-if="failure">
    {{ failure }} <button class="btn btn-sm" @click="retry">Retry</button
    ><button class="btn btn-sm" @click="failure = ''">Dismiss</button>
  </div>
</template>
