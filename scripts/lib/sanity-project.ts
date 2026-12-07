/**
 * El Ranchero's Sanity project. The id is public; tokens stay in env.
 * Scripts refuse any other id so a copied .env cannot export or write another client's project.
 */
export const EL_RANCHERO_SANITY_PROJECT_ID = 'jntapqhj';
export const EL_RANCHERO_SITE_FOLDER = 'el-ranchero';

export function elRancheroSanityProjectId(fromEnv: string | undefined): string {
  const projectId = fromEnv?.trim() ?? '';
  if (projectId && projectId !== EL_RANCHERO_SANITY_PROJECT_ID) {
    throw new Error(
      `Refusing Sanity project "${projectId}". El Ranchero is locked to ${EL_RANCHERO_SANITY_PROJECT_ID}.`
    );
  }
  return EL_RANCHERO_SANITY_PROJECT_ID;
}
