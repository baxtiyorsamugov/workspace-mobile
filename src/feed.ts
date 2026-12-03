import { request } from './api';

export type FeedComment = {
  id: string;
  authorUserId: string;
  body: string;
  parentCommentId: string | null;
  createdAt: string;
};

export type FeedPost = {
  id: string;
  authorUserId: string | null;
  systemKind: string | null;
  title: string;
  body: string;
  isPinned: boolean;
  likedByCurrentUser: boolean;
  likeCount: number;
  comments: FeedComment[];
  createdAt: string;
};

export type Feed = {
  posts: FeedPost[];
  people: ReadonlyMap<string, string>;
  canCreate: boolean;
  canInteract: boolean;
};

function readComment(value: unknown): FeedComment[] {
  const item = value as Partial<FeedComment> | null;
  if (typeof item?.id !== 'string' || typeof item.authorUserId !== 'string'
    || typeof item.body !== 'string' || typeof item.createdAt !== 'string') return [];
  return [{
    id: item.id, authorUserId: item.authorUserId, body: item.body, createdAt: item.createdAt,
    parentCommentId: typeof item.parentCommentId === 'string' ? item.parentCommentId : null,
  }];
}

export function readFeedPosts(value: unknown): FeedPost[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    const post = entry as Partial<FeedPost> | null;
    if (typeof post?.id !== 'string' || typeof post.title !== 'string'
      || typeof post.body !== 'string' || typeof post.createdAt !== 'string') return [];
    return [{
      id: post.id, title: post.title, body: post.body, createdAt: post.createdAt,
      authorUserId: typeof post.authorUserId === 'string' ? post.authorUserId : null,
      systemKind: typeof post.systemKind === 'string' ? post.systemKind : null,
      isPinned: post.isPinned === true,
      likedByCurrentUser: post.likedByCurrentUser === true,
      likeCount: typeof post.likeCount === 'number' && Number.isSafeInteger(post.likeCount) && post.likeCount >= 0
        ? post.likeCount : 0,
      comments: Array.isArray(post.comments) ? post.comments.flatMap(readComment) : [],
    }];
  });
}

async function changePost(
  origin: string, token: string, path: string, method: 'POST' | 'PUT' | 'DELETE',
  body?: object, expectedId?: string,
): Promise<FeedPost> {
  return request(origin, '/feed/posts' + path, {
    method,
    headers: body
      ? { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
      : { Authorization: 'Bearer ' + token },
    body: body ? JSON.stringify(body) : undefined,
  }, async response => {
    const [post] = readFeedPosts([await response.json()]);
    if (!post || (expectedId && post.id !== expectedId)) throw new Error('Invalid feed post response');
    return post;
  });
}

export function createFeedPost(origin: string, token: string, title: string, body: string) {
  return changePost(origin, token, '', 'POST', { title, body });
}

export function commentOnFeedPost(
  origin: string, token: string, id: string, body: string, parentCommentId: string | null,
) {
  return changePost(origin, token, '/' + encodeURIComponent(id) + '/comments',
    'POST', { body, parentCommentId }, id);
}

export function setFeedLike(origin: string, token: string, id: string, liked: boolean) {
  return changePost(origin, token, '/' + encodeURIComponent(id) + '/like', liked ? 'PUT' : 'DELETE', undefined, id);
}
