import React, { useMemo, useState } from 'react';
import {
  Ban,
  ChevronDown,
  ChevronUp,
  Loader2,
  RotateCcw,
  Search,
  Send,
  X,
} from 'lucide-react';
import { ChatRequest, FamilyProfile } from '../lib/supabase';
import { formatMemberRelationAndTitle } from '../lib/profileUtils';
import { Avatar } from './Avatar';

interface NewRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserId: string;
  profiles: FamilyProfile[];
  existingPeerIds: Set<string>;
  declinedOrBlockedRequests?: ChatRequest[];
  onSendRequest: (receiverId: string, introMessage: string) => Promise<void>;
  onReconnectOrUnblock?: (req: ChatRequest) => Promise<boolean>;
}

export const NewRequestModal: React.FC<NewRequestModalProps> = ({
  isOpen,
  onClose,
  currentUserId,
  profiles,
  existingPeerIds,
  declinedOrBlockedRequests = [],
  onSendRequest,
  onReconnectOrUnblock,
}) => {
  const [query, setQuery] = useState('');
  const [selectedPeer, setSelectedPeer] = useState<FamilyProfile | null>(null);
  const [intro, setIntro] = useState(
    'Assalamu Alaikum! May I connect with you on Family Deen Chat?'
  );
  const [sending, setSending] = useState(false);
  const [showDeclinedSection, setShowDeclinedSection] = useState(false);
  const [reconnectingId, setReconnectingId] = useState<string | null>(null);

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return profiles
      .filter(
        (p) =>
          p.id !== currentUserId &&
          !existingPeerIds.has(p.id) &&
          p.verification_status === 'verified' &&
          !p.is_blocked &&
          p.is_discoverable !== false
      )
      .filter((p) => {
        if (!q) return true;
        return (
          p.full_name.toLowerCase().includes(q) ||
          (p.email && p.email.toLowerCase().includes(q)) ||
          (p.phone && p.phone.toLowerCase().includes(q)) ||
          (p.family_relation && p.family_relation.toLowerCase().includes(q)) ||
          (p.custom_title && p.custom_title.toLowerCase().includes(q))
        );
      });
  }, [profiles, currentUserId, existingPeerIds, query]);

  const matchingDeclinedOrBlocked = useMemo(() => {
    const q = query.trim().toLowerCase();
    return declinedOrBlockedRequests
      .map((req) => {
        const peerId =
          req.sender_id === currentUserId ? req.receiver_id : req.sender_id;
        const peer =
          (req.sender_id === currentUserId ? req.receiver : req.sender) ||
          profiles.find((p) => p.id === peerId);
        return { req, peer };
      })
      .filter(({ peer }) => {
        if (!peer || peer.is_blocked || peer.is_discoverable === false) {
          return false;
        }
        if (!q) return true;
        return (
          peer.full_name.toLowerCase().includes(q) ||
          (peer.email && peer.email.toLowerCase().includes(q)) ||
          (peer.phone && peer.phone.toLowerCase().includes(q)) ||
          (peer.family_relation &&
            peer.family_relation.toLowerCase().includes(q)) ||
          (peer.custom_title && peer.custom_title.toLowerCase().includes(q))
        );
      });
  }, [declinedOrBlockedRequests, currentUserId, profiles, query]);

  if (!isOpen) return null;

  const hasSearchQuery = query.trim().length > 0;
  const shouldShowDeclinedList =
    matchingDeclinedOrBlocked.length > 0 &&
    (hasSearchQuery || showDeclinedSection);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPeer) return;
    setSending(true);
    try {
      await onSendRequest(selectedPeer.id, intro.trim());
      setSelectedPeer(null);
      onClose();
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Send Family Chat Request"
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 pt-safe-header sm:p-4"
    >
      <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2EBE4] shadow-xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="sm:hidden w-10 h-1.5 bg-[#D4E2D7] rounded-full mx-auto mt-3 shrink-0" />

        <div className="px-5 py-4 border-b border-[#E2EBE4] flex items-center justify-between">
          <div>
            <h2 className="font-serif text-lg font-semibold text-[#0F2419]">
              Send Chat Request
            </h2>
            <p className="text-xs text-[#4A6355]">
              Connect 1-to-1 with a Saddam Family member
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4A6355] hover:bg-[#F2F6F3]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#4A6355] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, relation, phone, or email..."
              className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
            />
          </div>

          <div className="space-y-2 max-h-60 overflow-y-auto">
            {candidates.length === 0 ? (
              <p className="text-xs text-[#4A6355] text-center py-6 border border-[#E2EBE4] rounded-2xl bg-[#FAFBF9]">
                {matchingDeclinedOrBlocked.length > 0
                  ? 'No new unconnected members match your search. See Declined / Blocked Contacts below to unblock or reconnect.'
                  : 'No new family members found matching your search. Invite family members to create a profile to connect.'}
              </p>
            ) : (
              candidates.map((member) => {
                const isSelected = selectedPeer?.id === member.id;
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => setSelectedPeer(member)}
                    className={`w-full min-h-[56px] p-3 rounded-2xl border text-left flex items-center gap-3 transition-colors ${
                      isSelected
                        ? 'border-[#15803D] bg-[#F2F6F3]'
                        : 'border-[#E2EBE4] bg-white hover:bg-[#FAFBF9]'
                    }`}
                  >
                    <Avatar
                      src={member.avatar_url}
                      name={member.full_name}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-sm text-[#0F2419] truncate">
                        {member.full_name}
                      </p>
                      <p className="text-xs text-[#4A6355] truncate">
                        {formatMemberRelationAndTitle(member)}
                        {member.phone ? ` · ${member.phone}` : ''} ·{' '}
                        {member.role === 'super_admin' || member.is_admin
                          ? 'Super Admin'
                          : member.verification_status === 'verified'
                            ? 'Verified'
                            : 'Pending Verification'}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {selectedPeer && (
            <form
              onSubmit={handleSend}
              className="space-y-3 pt-2 border-t border-[#E2EBE4]"
            >
              <div>
                <label
                  htmlFor="new-req-intro"
                  className="block text-xs font-medium text-[#4A6355] mb-1"
                >
                  Salam Greeting to {selectedPeer.full_name}
                </label>
                <textarea
                  id="new-req-intro"
                  rows={2}
                  value={intro}
                  onChange={(e) => setIntro(e.target.value)}
                  className="w-full p-3 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                />
              </div>

              <button
                type="submit"
                disabled={sending}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                {sending ? 'Sending Request...' : 'Send Chat Request'}
              </button>
            </form>
          )}

          {matchingDeclinedOrBlocked.length > 0 && onReconnectOrUnblock && (
            <div className="pt-2 border-t border-[#E2EBE4] space-y-2.5">
              <button
                type="button"
                onClick={() => setShowDeclinedSection((v) => !v)}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#FAFBF9] hover:bg-[#F2F6F3] border border-[#E2EBE4] flex items-center justify-between gap-2 text-xs font-semibold text-[#0F2419] transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Ban className="w-3.5 h-3.5 text-red-600 shrink-0" />
                  <span>
                    Declined / Blocked Contacts ({matchingDeclinedOrBlocked.length})
                  </span>
                </span>
                {shouldShowDeclinedList ? (
                  <ChevronUp className="w-4 h-4 text-[#4A6355]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#4A6355]" />
                )}
              </button>

              {shouldShowDeclinedList && (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                  {matchingDeclinedOrBlocked.map(({ req, peer }) => {
                    if (!peer) return null;
                    const isBlocked = req.status === 'blocked';
                    const isBusy = reconnectingId === req.id;
                    return (
                      <div
                        key={req.id}
                        className="rounded-2xl border border-red-200/80 bg-red-50/35 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar
                            src={peer.avatar_url}
                            name={peer.full_name}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-semibold text-[#0F2419] truncate">
                              {peer.full_name}
                            </p>
                            <p className="text-[11px] text-[#4A6355] truncate">
                              {formatMemberRelationAndTitle(peer)} ·{' '}
                              <span className="text-red-700 font-semibold">
                                {isBlocked
                                  ? 'Blocked Contact'
                                  : 'Declined Request'}
                              </span>
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setReconnectingId(req.id);
                            try {
                              const ok = await onReconnectOrUnblock(req);
                              if (ok) {
                                onClose();
                              }
                            } finally {
                              setReconnectingId(null);
                            }
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-55 transition-colors whitespace-nowrap"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {isBusy ? 'Restoring...' : 'Unblock & Reconnect'}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
