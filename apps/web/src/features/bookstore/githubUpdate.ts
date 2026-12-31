import { GITHUB_REPOSITORY_URL } from '@hkb/shared';

/**
 * Build the prefilled GitHub Issue Form URL for correcting a bookstore. The
 * field ids (`bookstore_name`, `bookstore_ref`) match `.github/ISSUE_TEMPLATE/update-bookstore.yml`.
 */
export function githubUpdateUrl(bookstore: { displayName: string; slug: string }): string {
  const query = new URLSearchParams({
    template: 'update-bookstore.yml',
    title: `[更新書店] ${bookstore.displayName}`,
    bookstore_name: bookstore.displayName,
    bookstore_ref: bookstore.slug,
  });
  return `${GITHUB_REPOSITORY_URL}/issues/new?${query.toString()}`;
}
