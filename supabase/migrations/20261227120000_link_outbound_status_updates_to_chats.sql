-- Put the status updates the shop already sent into the customers' chats.
--
-- WHY
--   Every payment, application and completion update goes out through the
--   outbox, and the outbox writes its row with no `conversation_id` and no
--   `message_body`. The inbox thread reads by `conversation_id`, so none of
--   them has ever appeared in a chat. The owner's words: "messeges arahe
--   jarahe lekin dikh nahin rahe chats mein."
--
--   An operator opening a chat was being shown a conversation with its own
--   half missing, and replying on that basis.
--
--   `src/lib/whatsapp/conversation-link.ts` fixes it going forward. This
--   migration is the history.
--
-- WHAT IT TOUCHES
--   Only outbound rows that have no conversation AND whose recipient already
--   has one. Measured before writing: 192 orphans, of which 47 match an
--   existing chat and 145 went to people who have never messaged the
--   business.
--
--   Those 145 are deliberately left alone. A conversation row means "there
--   is a thread with this person"; inventing one for a notification would
--   fill the inbox with chats nobody can answer, because the 24-hour window
--   would be shut on every one of them.
--
-- MATCHING
--   On the last ten digits. `phone_number` holds a bare ten-digit number on
--   most rows and a 91-prefixed one on others, written by different code
--   paths over a year, so comparing tails is what finds the row either way.
--   Ten digits is specific enough that two Indian mobiles cannot collide.
--
-- ROLLBACK
--   update whatsapp_messages set conversation_id = null
--    where safe_metadata->>'linked_by' = '20261227120000';
--   The `linked_by` stamp exists for exactly that: nothing else in the table
--   carries it, so the rows this migration touched can be found again.

begin;

with target as (
  select
    m.id,
    c.id as conversation_id,
    coalesce(
      nullif(
        (
          select string_agg(trim(both from value), ' · ')
          from jsonb_array_elements_text(
            case
              when jsonb_typeof(m.payload -> 'template_params') = 'array'
                then m.payload -> 'template_params'
              else '[]'::jsonb
            end
          ) as value
          where trim(both from value) <> ''
        ),
        ''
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
  -- Only fill a body that is empty: a row that already carries its own text
  -- keeps it.
  message_body    = coalesce(nullif(m.message_body, ''), t.body),
  sender_type     = coalesce(nullif(m.sender_type, ''), 'system'),
  timestamp       = coalesce(m.timestamp, t.happened_at),
  safe_metadata   = coalesce(m.safe_metadata, '{}'::jsonb) || jsonb_build_object('linked_by', '20261227120000'),
  updated_at      = now()
from target t
where m.id = t.id;

-- The chat list orders by `last_message_at`. Without this the thread would
-- show an update the list did not know about — two screens disagreeing about
-- the same chat. Only moves the clock forward, never back.
with newest as (
  select m.conversation_id, max(coalesce(m.timestamp, m.sent_at, m.created_at)) as at
  from whatsapp_messages m
  where m.safe_metadata ->> 'linked_by' = '20261227120000'
  group by m.conversation_id
)
update whatsapp_conversations c
set last_message_at = n.at,
    updated_at = now()
from newest n
where c.id = n.conversation_id
  and (c.last_message_at is null or c.last_message_at < n.at);

commit;
