import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { closeUnsavedForm, useSectionBack } from './EdgeBack';
import { ApiError } from './api';
import { commentOnFeedPost, createFeedPost, setFeedLike, type Feed, type FeedComment, type FeedPost } from './feed';
import { useFullWorkspaceRecord } from './fullWorkspaceRecord';
import { colors, layout } from './theme';
import type { AuthorizedRequest } from './workspace';

type Props = {
  feed: Feed;
  disabled: boolean;
  refreshing: boolean;
  error: string;
  request: AuthorizedRequest;
  refresh: () => void;
  onUpdate: (post: FeedPost) => void;
};

const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });

function dateLabel(value: string) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? dateFormat.format(timestamp) : '';
}

function personName(people: Feed['people'], id: string | null) {
  return (id && people.get(id)) || 'Сотрудник';
}

function PostCard({ post, people, onPress }: { post: FeedPost; people: Feed['people']; onPress?: () => void }) {
  const author = post.systemKind === 'birthday' ? 'Команда Yuksalish' : personName(people, post.authorUserId);
  const initials = author.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const content = <>
    <View style={styles.postHeader}>
      <View style={styles.avatar} accessible={false}><Text style={styles.avatarText}>{initials}</Text></View>
      <View style={styles.authorLine}>
        <Text style={styles.author}>{author}</Text>
        <Text style={styles.meta}>{dateLabel(post.createdAt)}</Text>
      </View>
      {onPress && <SymbolView name="chevron.right" size={13} tintColor={colors.muted} />}
    </View>
    {post.isPinned && <View style={styles.pin}>
      <SymbolView name="pin.fill" size={12} tintColor={colors.link} />
      <Text style={styles.pinText}>Закреплено</Text>
    </View>}
    <Text style={styles.postTitle} accessibilityRole={onPress ? undefined : 'header'}>{post.title}</Text>
    <Text style={styles.body} numberOfLines={onPress ? 3 : undefined}>{post.body}</Text>
    {onPress && <View style={styles.metrics}>
      <View style={styles.metric} accessibilityLabel={'Отметок «Нравится»: ' + post.likeCount} accessible>
        <SymbolView name={post.likedByCurrentUser ? 'hand.thumbsup.fill' : 'hand.thumbsup'} size={15} tintColor={colors.link} />
        <Text style={styles.meta}>{post.likeCount}</Text>
      </View>
      <View style={styles.metric} accessibilityLabel={'Комментарии: ' + post.comments.length} accessible>
        <SymbolView name="bubble.left" size={15} tintColor={colors.link} />
        <Text style={styles.meta}>{post.comments.length}</Text>
      </View>
    </View>}
  </>;
  return onPress ? <Pressable
    accessibilityRole="button" accessibilityLabel={post.title + (post.isPinned ? ', закреплено' : '')}
    accessibilityHint="Открыть объявление и комментарии" onPress={onPress}
    style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
    {content}
  </Pressable> : <View style={styles.card}>{content}</View>;
}

export default function FeedScreen({ feed, disabled, refreshing, error, request, refresh, onUpdate }: Props) {
  const insets = useSafeAreaInsets();
  const pending = useRef(false);
  const discussion = useRef<FlatList<FeedComment>>(null);
  const [sending, setSending] = useState(false);
  const [compose, setCompose] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [reply, setReply] = useState<FeedComment | null>(null);
  const [notice, setNotice] = useState<{ text: string; comment: boolean } | null>(null);
  const [waitForFeed, setWaitForFeed] = useState<Feed | null>(null);
  const awaitingRefresh = waitForFeed === feed;
  const busy = disabled || sending;
  const selected = feed.posts.find(post => post.id === selectedId);
  const replyId = selected?.comments.some(item => item.id === reply?.id) ? reply?.id ?? null : null;
  const contentStyle = [styles.content, { paddingBottom: insets.bottom + 20 }];

  function resetDraft() {
    setTitle('');
    setBody('');
    setReply(null);
    setNotice(null);
    setWaitForFeed(null);
  }

  function close() {
    resetDraft();
    setCompose(false);
    setSelectedId(null);
  }

  async function submit(action: 'publish' | 'comment' | 'like') {
    if (busy || pending.current || awaitingRefresh) return;
    if (action === 'publish' && (!feed.canCreate || !title.trim() || !body.trim())) return;
    if (action !== 'publish' && (!feed.canInteract || !selected)) return;
    if (action === 'comment' && (!body.trim() || (reply && !replyId))) return;

    pending.current = true;
    setSending(true);
    setNotice(null);
    try {
      const updated = await request((origin, token) => {
        if (action === 'publish') return createFeedPost(origin, token, title.trim(), body.trim());
        if (!selected) throw new Error('No selected feed post');
        return action === 'comment' ? commentOnFeedPost(origin, token, selected.id, body.trim(), replyId)
          : setFeedLike(origin, token, selected.id, !selected.likedByCurrentUser);
      });
      onUpdate(updated);
      if (action === 'publish') {
        setCompose(false);
        setSelectedId(updated.id);
      }
      if (action !== 'like') resetDraft();
    } catch (failure) {
      const report = (text: string) => setNotice({ text, comment: action === 'comment' });
      if (failure instanceof ApiError && failure.status === 403) {
        setWaitForFeed(feed);
        report('Действие недоступно. Обновите ленту, чтобы проверить права.');
      } else if (failure instanceof ApiError && failure.status === 404 && selected && action !== 'publish') {
        setWaitForFeed(feed);
        report('Объявление больше недоступно. Обновите ленту.');
      } else if (failure instanceof ApiError && failure.status === 422) {
        report('Workspace не принял данные. Проверьте текст и выбранный комментарий.');
      } else if (action === 'like') {
        report('Не удалось обновить отметку. Попробуйте ещё раз.');
      } else {
        setWaitForFeed(feed);
        report('Workspace не подтвердил отправку. Обновите ленту и проверьте, появился ли текст, прежде чем отправлять снова.');
      }
    } finally {
      pending.current = false;
      setSending(false);
    }
  }

  useFullWorkspaceRecord('feed', selected?.id);
  useSectionBack(Boolean(compose || selectedId), () => {
    if (sending) return;
    if (reply) setReply(null);
    else closeUnsavedForm(Boolean(title || body), close);
  });

  const back = (
    <Pressable accessibilityRole="button" accessibilityLabel="К ленте" disabled={sending} onPress={close} style={styles.back}>
      <SymbolView name="chevron.left" size={14} tintColor={colors.link} />
      <Text style={styles.link}>К ленте</Text>
    </Pressable>
  );

  function actionNotice(atComment = false) {
    if (!notice || atComment !== (notice.comment && Boolean(selected && feed.canInteract))) return null;
    return <>
      <Text accessibilityRole="alert" style={styles.error}>{notice.text}</Text>
      {awaitingRefresh && <Pressable accessibilityRole="button" disabled={busy} onPress={refresh} style={styles.back}>
        <Text style={styles.link}>Обновить ленту</Text>
      </Pressable>}
    </>;
  }

  const notices = <>
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {actionNotice()}
  </>;

  if (compose) {
    const unavailable = busy || awaitingRefresh || !feed.canCreate || !title.trim() || !body.trim();
    return <ScrollView key="compose" contentContainerStyle={contentStyle} automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
      {back}
      <Text accessibilityRole="header" style={styles.heading}>Новое объявление</Text>
      {notices}
      {!feed.canCreate && <Text style={styles.meta}>Публикация недоступна для вашей роли.</Text>}
      <View style={styles.card}>
        <Text style={styles.label}>Заголовок</Text>
        <TextInput accessibilityLabel="Заголовок" value={title} onChangeText={setTitle}
          editable={!busy && feed.canCreate} maxLength={240} style={styles.input} />
        <Text style={styles.label}>Текст объявления</Text>
        <TextInput accessibilityLabel="Текст объявления" value={body} onChangeText={setBody}
          editable={!busy && feed.canCreate} maxLength={20000} multiline style={[styles.input, styles.multiline]} />
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: unavailable, busy: sending }}
          disabled={unavailable} onPress={() => void submit('publish')}
          style={[styles.primary, unavailable && styles.disabled]}>
          <Text style={styles.primaryText}>{sending ? 'Публикация…' : 'Опубликовать'}</Text>
        </Pressable>
      </View>
    </ScrollView>;
  }

  if (selectedId) {
    if (!selected) return <ScrollView key="unavailable" contentContainerStyle={contentStyle}>
      {back}
      {notices}
      <Text accessibilityRole="header" style={styles.heading}>Объявление недоступно</Text>
      <Text style={styles.meta}>Возможно, его удалили или доступ изменился.</Text>
    </ScrollView>;

    const interactionDisabled = busy || awaitingRefresh;
    const commentDisabled = interactionDisabled || !body.trim() || Boolean(reply && !replyId);
    const comments = new Map(selected.comments.map(item => [item.id, item]));
    return <FlatList<FeedComment> ref={discussion} key={selected.id} data={selected.comments} keyExtractor={item => item.id}
      contentContainerStyle={contentStyle} automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
      onRefresh={busy ? undefined : refresh} refreshing={refreshing}
      ListHeaderComponent={<View style={styles.section}>
        {back}
        {notices}
        <PostCard post={selected} people={feed.people} />
        {feed.canInteract ? <Pressable accessibilityRole="button"
          accessibilityLabel={(selected.likedByCurrentUser ? 'Убрать отметку «Нравится»' : 'Мне нравится') + '. Всего: ' + selected.likeCount}
          accessibilityState={{ selected: selected.likedByCurrentUser, disabled: interactionDisabled }}
          disabled={interactionDisabled} onPress={() => void submit('like')}
          style={[styles.action, selected.likedByCurrentUser && styles.liked]}>
          <SymbolView name={selected.likedByCurrentUser ? 'hand.thumbsup.fill' : 'hand.thumbsup'} size={17} tintColor={colors.link} />
          <Text style={styles.link}>Нравится · {selected.likeCount}</Text>
        </Pressable> : <Text style={styles.meta}>Нравится · {selected.likeCount}</Text>}
        <Text accessibilityRole="header" style={styles.subheading}>Комментарии · {selected.comments.length}</Text>
        {!selected.comments.length && <Text style={styles.meta}>Пока нет комментариев.</Text>}
      </View>}
      renderItem={({ item }) => {
        const parent = item.parentCommentId ? comments.get(item.parentCommentId) : undefined;
        const author = personName(feed.people, item.authorUserId);
        return <View style={[styles.card, parent && styles.replyCard]}>
          <Text style={styles.author}>{author}</Text>
          {parent && <Text style={styles.meta}>В ответ на комментарий · {personName(feed.people, parent.authorUserId)}</Text>}
          <Text style={styles.body}>{item.body}</Text>
          <Text style={styles.meta}>{dateLabel(item.createdAt)}</Text>
          {feed.canInteract && <Pressable accessibilityRole="button" accessibilityLabel={'Ответить: ' + author}
            disabled={interactionDisabled} onPress={() => {
              setReply(item);
              discussion.current?.scrollToEnd();
            }} style={styles.back}>
            <Text style={styles.link}>Ответить</Text>
          </Pressable>}
        </View>;
      }}
      ItemSeparatorComponent={() => <View style={styles.separator} />}
      ListFooterComponent={feed.canInteract ? <View style={[styles.card, styles.commentForm]}>
        {actionNotice(true)}
        {reply && <View style={styles.replyHeader}>
          <Text style={styles.meta}>
            {replyId ? 'В ответ на комментарий · ' + personName(feed.people, reply.authorUserId) : 'Комментарий для ответа недоступен.'}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Отменить ответ" disabled={sending}
            onPress={() => setReply(null)} style={styles.back}>
            <SymbolView name="xmark" size={15} tintColor={colors.link} />
          </Pressable>
        </View>}
        <Text style={styles.label}>Комментарий</Text>
        <TextInput accessibilityLabel="Комментарий" value={body} onChangeText={setBody}
          maxLength={4000} editable={!busy} multiline style={[styles.input, styles.commentInput]} />
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: commentDisabled, busy: sending }}
          disabled={commentDisabled} onPress={() => void submit('comment')}
          style={[styles.primary, commentDisabled && styles.disabled]}>
          <Text style={styles.primaryText}>{sending ? 'Отправка…' : 'Отправить комментарий'}</Text>
        </Pressable>
      </View> : undefined}
    />;
  }

  return <FlatList<FeedPost> key="feed" data={feed.posts} keyExtractor={post => post.id}
    contentContainerStyle={contentStyle} refreshing={refreshing} onRefresh={busy ? undefined : refresh}
    ListHeaderComponent={<View style={styles.section}>
      <View style={styles.headingBlock}>
        <Text accessibilityRole="header" style={styles.heading}>Лента</Text>
        <Text style={styles.meta}>Новости, решения и обсуждения компании</Text>
      </View>
      {notices}
      {feed.canCreate && <Pressable accessibilityRole="button" disabled={busy} onPress={() => setCompose(true)} style={styles.primary}>
        <SymbolView name="plus" size={17} tintColor={colors.surface} />
        <Text style={styles.primaryText}>Новое объявление</Text>
      </Pressable>}
    </View>}
    ListEmptyComponent={<View style={styles.card}><Text style={styles.meta}>В ленте пока нет объявлений.</Text></View>}
    ItemSeparatorComponent={() => <View style={styles.separator} />}
    renderItem={({ item }) => <PostCard post={item} people={feed.people} onPress={() => setSelectedId(item.id)} />}
  />;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: layout.inset, paddingTop: 12 },
  section: { gap: 10, marginBottom: 10 },
  headingBlock: { paddingBottom: 8, gap: 4 },
  heading: { color: colors.ink, fontSize: 28, fontWeight: '600' },
  subheading: { color: colors.navy, fontSize: 18, fontWeight: '700' },
  card: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, borderRadius: layout.card, padding: layout.inset, backgroundColor: colors.surface, gap: 8 },
  pressed: { backgroundColor: colors.selected },
  postHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { minWidth: 38, minHeight: 38, borderRadius: 19, backgroundColor: colors.selected,
    alignItems: 'center', justifyContent: 'center', padding: 7 },
  avatarText: { color: colors.link, fontSize: 13, fontWeight: '700' },
  authorLine: { flex: 1, gap: 2 },
  author: { color: colors.navy, fontSize: 14, fontWeight: '700' },
  meta: { color: colors.muted, fontSize: 14, flexShrink: 1 },
  pin: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: colors.selected, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  pinText: { color: colors.link, fontSize: 12, fontWeight: '600' },
  postTitle: { color: colors.navy, fontSize: 20, fontWeight: '700' },
  body: { color: colors.ink, fontSize: 16, lineHeight: 23 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, paddingTop: 3 },
  metric: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  action: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 44,
    paddingHorizontal: 12, borderWidth: 1, borderColor: colors.line, borderRadius: layout.control, backgroundColor: colors.surface },
  liked: { backgroundColor: colors.selected, borderColor: colors.turquoise },
  separator: { height: 10 },
  back: { alignSelf: 'flex-start', minHeight: 44, minWidth: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
  link: { color: colors.link, fontSize: 15, fontWeight: '600' },
  label: { color: colors.navy, fontSize: 15, fontWeight: '600' },
  input: { minHeight: 44, padding: 10, fontSize: 16, color: colors.ink, borderRadius: layout.control,
    borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  multiline: { minHeight: 132, textAlignVertical: 'top' },
  commentInput: { minHeight: 72, textAlignVertical: 'top' },
  commentForm: { marginTop: 10 },
  replyCard: { marginLeft: 12 },
  replyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  primary: { minHeight: 46, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 7,
    borderRadius: layout.control, paddingHorizontal: layout.inset, paddingVertical: 8, backgroundColor: colors.navy },
  primaryText: { color: colors.surface, fontSize: 15, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  disabled: { opacity: 0.5 },
  error: { color: colors.error, fontSize: 14, paddingVertical: 6 },
});
