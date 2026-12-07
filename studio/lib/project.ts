/**
 * Keep in sync with src/lib/sanity/project.ts.
 * Studio cannot import from the Astro app, so the lock lives in both places.
 */
export const EL_RANCHERO_SANITY_PROJECT_ID = 'jntapqhj';

export function elRancheroSanityProjectId(fromEnv: string | undefined): string {
  const projectId = fromEnv?.trim() ?? '';
  if (projectId && projectId !== EL_RANCHERO_SANITY_PROJECT_ID) {
    throw new Error(
      `Refusing Sanity project "${projectId}". El Ranchero Studio is locked to ${EL_RANCHERO_SANITY_PROJECT_ID}. Do not deploy or log this Studio into another project.`
    );
  }
  return EL_RANCHERO_SANITY_PROJECT_ID;
}
