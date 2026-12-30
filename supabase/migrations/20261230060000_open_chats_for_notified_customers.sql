-- Open a chat for everyone the business has WhatsApped but who has none.
--
-- WHY
--   The previous migration (20261227120000) linked status updates to chats
--   that already existed and deliberately left the rest alone, reasoning that
--   a notification is not a conversation.
--
--   That reasoning was wrong, and production said so: 158 messages to 94
--   people had reached their phones with no chat anywhere in the inbox. The
--   owner reported the same complaint twice — "messgar arae jatahe lekin chat
--   mein show nahin horahe."
--
--   A WhatsApp message that lands on somebody's phone IS a conversation. The
--   24-hour window decides whether a free-form reply may be sent; it does not
--   decide whether the operator is allowed to see what the business said.
--
-- WHAT IT DOES
--   1. Creates a conversation for each distinct recipient who has an outbound
--      message that REACHED them (sent, delivered or read) and no chat.
--   2. Files every unlinked outbound message for those numbers into it.
--
--   Names: see the comment on the select below — a chat gets one only when
--   every message to that number agrees, because these are often partners'
--   phones carrying other people's application updates.
--
--   A message that failed does not open a chat — nothing arrived, so there is
--   no thread — but it is filed if a chat exists for that number by then, so
--   the operator can see the attempt and that it did not go.
--
-- MATCHING
--   On the last ten digits: `phone_number` holds ten digits on most rows and a
--   91-prefixed number on others, written by different code paths over a year.
--
-- ROLLBACK
--   delete from whatsapp_conversations
--    where metadata->>'opened_by' = 'outbound_notification_backfill';
--   (Linked messages return to conversation_id null by the foreign key, or
--   clear them first with the same marker on safe_metadata.linked_by.)

begin;

-- 1. A chat for each person who actually received something and has none.
with reached as (
  select distinct
    right(regexp_replace(coalesce(m.recipient, ''), '\D', '', 'g'), 10) as tail,
    max(regexp_replace(coalesce(m.recipient, ''), '\D', '', 'g')) as full_digits,
    -- One name only if every message to this number carries the same one.
    -- These numbers belong to CSC partners who file applications for walk-in
    -- customers: production has numbers that received updates for two or
    -- three different applicants. The name in a status update is the
    -- APPLICANT's, not the phone owner's, so a number with several of them
    -- gets no name at all — the list shows the number, which is true, and
    -- Meta's profile_name fills it in the moment they message.
    case
      when count(distinct nullif(trim(coalesce(m.payload ->> 'user_name', '')), '')) = 1
        then max(nullif(trim(coalesce(m.payload ->> 'user_name', '')), ''))
      else null
    end as user_name,
    min(coalesce(m.sent_at, m.created_at)) as first_at,
    max(coalesce(m.sent_at, m.created_at)) as last_at
  from whatsapp_messages m
  where m.direction = 'outbound'
    and m.conversation_id is null
    and m.status in ('sent', 'delivered', 'read')
    and length(regexp_replace(coalesce(m.recipient, ''), '\D', '', 'g')) >= 10
  group by 1
)
insert into whatsapp_conversations
  (wa_id, phone_number, customer_name, status, last_message_at, unread_count, metadata, created_at, updated_at)
select
  case when length(r.full_digits) >= 11 then r.full_digits else '91' || r.tail end,
  r.tail,
  r.user_name,
  'open',
  r.last_at,
  0, -- the business sent these; nothing waits on the operator to read them
  jsonb_build_object('opened_by', 'outbound_notification_backfill'),
  r.first_at,
  now()
from reached r
where not exists (
  select 1 from whatsapp_conversations c
  where right(regexp_replace(coalesce(c.phone_number, ''), '\D', '', 'g'), 10) = r.tail
     or right(regexp_replace(coalesce(c.wa_id, ''), '\D', '', 'g'), 10) = r.tail
);

-- 2. File every unlinked outbound message into the chat for its number —
--    including the failures, now that a chat exists to hold them.
with target as (
  select
    m.id,
    c.id as conversation_id,
    coalesce(
      nullif(
        (
          select string_agg(trim(both from value), ' · ')
          from jsonb_array_elements_text(
            case when jsonb_typeof(m.payload -> 'template_params') = 'array'
                 then m.payload -> 'template_params' else '[]'::jsonb end
          ) as value
          where trim(both from value) <> ''
        ), ''
      ),
      nullif('Sent template: ' || coalesce(m.template_name, ''), 'Sent template: '),
      'Sent a WhatsApp template'
    ) as body,
    coalesce(m.sent_at, m.created_at) as happened_at
  from whatsapp_messages m
  join lateral (
    select wc.id, wc.last_message_at
    from whatsapp_conversations wc
    where right(regexp_replace(coalesce(wc.phone_number, ''), '\D', '', 'g'), 10)
            = right(regexp_replace(coalesce(m.recipient, ''), '\D', '', 'g'), 10)
       or right(regexp_replace(coalesce(wc.wa_id, ''), '\D', '', 'g'), 10)
            = right(regexp_replace(coalesce(m.recipient, ''), '\D', '', 'g'), 10)
    order by wc.last_message_at desc nulls last
    limit 1
  ) c on true
  where m.conversation_id is null
    and m.direction = 'outbound'
    and length(regexp_replace(coalesce(m.recipient, ''), '\D', '', 'g')) >= 10
)
update whatsapp_messages m
set
  conversation_id = t.conversation_id,
  message_type    = coalesce(nullif(m.message_type, ''), 'template'),
  message_body    = coalesce(nullif(m.message_body, ''), t.body),
  sender_type     = coalesce(nullif(m.sender_type, ''), 'system'),
  timestamp       = coalesce(m.timestamp, t.happened_at),
  safe_metadata   = coalesce(m.safe_metadata, '{}'::jsonb) || jsonb_build_object('linked_by', '20261230060000'),
  updated_at      = now()
from target t
where m.id = t.id;

-- 3. The chat list orders by last_message_at, so move it to the newest
--    message now filed. Forward only.
with newest as (
  select m.conversation_id, max(coalesce(m.timestamp, m.sent_at, m.created_at)) as at
  from whatsapp_messages m
  where m.safe_metadata ->> 'linked_by' = '20261230060000'
  group by m.conversation_id
)
update whatsapp_conversations c
set last_message_at = n.at, updated_at = now()
from newest n
where c.id = n.conversation_id
  and (c.last_message_at is null or c.last_message_at < n.at);

-- 4. Give each chat the preview its row shows, where it has none.
with newest_msg as (
  select distinct on (m.conversation_id)
    m.conversation_id, m.message_body
  from whatsapp_messages m
  where m.safe_metadata ->> 'linked_by' = '20261230060000'
  order by m.conversation_id, coalesce(m.timestamp, m.created_at) desc
)
update whatsapp_conversations c
set last_message_preview = left(nm.message_body, 1000), updated_at = now()
from newest_msg nm
where c.id = nm.conversation_id
  and coalesce(c.last_message_preview, '') = '';

commit;
