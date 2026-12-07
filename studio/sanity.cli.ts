import { defineCliConfig } from 'sanity/cli';

import { elRancheroSanityProjectId } from './lib/project';

export default defineCliConfig({
  api: {
    projectId: elRancheroSanityProjectId(process.env.SANITY_STUDIO_PROJECT_ID),
    dataset: process.env.SANITY_STUDIO_DATASET ?? 'production',
  },
  studioHost: process.env.SANITY_STUDIO_HOSTNAME ?? 'el-ranchero',
});
