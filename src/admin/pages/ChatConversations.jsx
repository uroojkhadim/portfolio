import React, { useState, useEffect, useCallback } from 'react'
import {
  MessageSquare,
  Search,
  Archive,
  CheckCircle2,
  Trash2,
  Send,
  RefreshCw,
  Clock,
  User,
  Bot,
  ShieldCheck,
} from 'lucide-react'
import api from '../hooks/useApi'
import { useToast } from '../components/Toast'
import ConfirmDialog from '../components/ConfirmDialog'
import LoadingSpinner from '../components/LoadingSpinner'
import EmptyState from '../components/EmptyState'

export default function ChatConversations() {
  const { addToast } = useToast()
  const [conversations, setConversations] = useState([])
  const [unreadTotal, setUnreadTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [sort, setSort] = useState('newest')

  const [selectedConv, setSelectedConv] = useState(null)
  const [messages, setMessages] = useState([])
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [replyText, setReplyText] = useState('')
  const [sendingReply, setSendingReply] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const fetchConversations = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (search.trim()) params.set('q', search.trim())
      if (statusFilter !== 'all') params.set('status', statusFilter)
      if (unreadOnly) params.set('unread', 'true')
      params.set('sort', sort)

      const data = await api.get(`/api/admin/chat-conversations?${params.toString()}`)
      setConversations(data.conversations || [])
      setUnreadTotal(data.unread_conversations || 0)
    } catch (err) {
      addToast(err.message || 'Failed to load chat conversations', 'error')
    } finally {
      setLoading(false)
    }
  }, [search, statusFilter, unreadOnly, sort, addToast])

  useEffect(() => {
    fetchConversations()
  }, [fetchConversations])

  const openConversation = async (conv) => {
    setLoadingDetail(true)
    try {
      const data = await api.get(`/api/admin/chat-conversations/${conv.conversation_uid}`)
      setSelectedConv(data.conversation)
      setMessages(data.messages || [])
      // Update unread badge in list
      setConversations((prev) =>
        prev.map((c) => (c.id === conv.id ? { ...c, unread_count: 0 } : c))
      )
      if (conv.unread_count > 0) {
        setUnreadTotal((u) => Math.max(0, u - 1))
      }
    } catch (err) {
      addToast(err.message || 'Failed to load conversation', 'error')
    } finally {
      setLoadingDetail(false)
    }
  }

  const updateStatus = async (conv, newStatus) => {
    try {
      const data = await api.patch(`/api/admin/chat-conversations/${conv.conversation_uid}`, {
        status: newStatus,
      })
      setSelectedConv(data.conversation)
      setConversations((prev) =>
        prev.map((c) => (c.id === conv.id ? data.conversation : c))
      )
      addToast(`Conversation marked as ${newStatus}`, 'success')
    } catch (err) {
      addToast(err.message || 'Failed to update status', 'error')
    }
  }

  const handleSendReply = async (e) => {
    e.preventDefault()
    if (!replyText.trim() || !selectedConv) return
    setSendingReply(true)
    try {
      const data = await api.post(
        `/api/admin/chat-conversations/${selectedConv.conversation_uid}/reply`,
        { content: replyText.trim() }
      )
      setMessages((prev) => [...prev, data.message])
      setReplyText('')
      addToast('Reply saved to conversation', 'success')
      fetchConversations()
    } catch (err) {
      addToast(err.message || 'Failed to send reply', 'error')
    } finally {
      setSendingReply(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      await api.delete(`/api/admin/chat-conversations/${deleteTarget.conversation_uid}`)
      addToast('Conversation deleted', 'success')
      if (selectedConv?.id === deleteTarget.id) {
        setSelectedConv(null)
        setMessages([])
      }
      setDeleteTarget(null)
      fetchConversations()
    } catch (err) {
      addToast(err.message || 'Failed to delete conversation', 'error')
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <MessageSquare className="w-6 h-6 text-indigo-500" />
            Chat Conversations
            {unreadTotal > 0 && (
              <span className="ml-2 px-2.5 py-0.5 text-xs font-semibold rounded-full bg-indigo-600 text-white">
                {unreadTotal} unread
              </span>
            )}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            View, search, reply to, and manage all public AI chatbot conversations.
          </p>
        </div>
        <button
          onClick={fetchConversations}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
        <div className="relative md:col-span-2">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by visitor ID, name, email, or message..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="closed">Closed</option>
          <option value="archived">Archived</option>
        </select>
        <div className="flex items-center gap-3">
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
          </select>
          <label className="flex items-center gap-1.5 text-sm cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => setUnreadOnly(e.target.checked)}
              className="rounded"
            />
            Unread
          </label>
        </div>
      </div>

      {/* Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Conversation List */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          {loading ? (
            <div className="p-8 flex justify-center">
              <LoadingSpinner />
            </div>
          ) : conversations.length === 0 ? (
            <EmptyState
              icon={MessageSquare}
              title="No conversations found"
              description="Visitor chatbot conversations will appear here automatically."
            />
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
              {conversations.map((conv) => {
                const isSelected = selectedConv?.id === conv.id
                return (
                  <button
                    key={conv.id}
                    onClick={() => openConversation(conv)}
                    className={`w-full text-left p-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                      isSelected ? 'bg-indigo-50/70 dark:bg-indigo-950/30' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-medium text-sm text-slate-900 dark:text-white truncate">
                        {conv.visitor_name || conv.visitor_id}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {conv.unread_count > 0 && (
                          <span className="px-2 py-0.5 text-[11px] font-semibold rounded-full bg-indigo-600 text-white">
                            {conv.unread_count}
                          </span>
                        )}
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 capitalize">
                          {conv.status}
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                      {conv.last_message_preview || 'No messages yet'}
                    </p>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mt-2">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(conv.last_activity_at).toLocaleString()}
                      </span>
                      <span>{conv.message_count} msgs</span>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Conversation Detail */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col min-h-[500px] max-h-[600px]">
          {!selectedConv ? (
            <div className="flex-1 flex items-center justify-center p-8 text-center text-slate-400">
              Select a conversation from the left to view its full history.
            </div>
          ) : loadingDetail ? (
            <div className="flex-1 flex items-center justify-center">
              <LoadingSpinner />
            </div>
          ) : (
            <>
              {/* Header */}
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-semibold text-slate-900 dark:text-white">
                    {selectedConv.visitor_name || selectedConv.visitor_id}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Started {new Date(selectedConv.started_at).toLocaleString()} • ID: {selectedConv.conversation_uid}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {selectedConv.status !== 'closed' && (
                    <button
                      onClick={() => updateStatus(selectedConv, 'closed')}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Close
                    </button>
                  )}
                  {selectedConv.status !== 'archived' && (
                    <button
                      onClick={() => updateStatus(selectedConv, 'archived')}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                    >
                      <Archive className="w-3.5 h-3.5" /> Archive
                    </button>
                  )}
                  <button
                    onClick={() => setDeleteTarget(selectedConv)}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-950/30 inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              </div>

              {/* Messages */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {messages.map((m) => {
                  const isVisitor = m.sender_type === 'visitor'
                  const isOwner = m.sender_type === 'owner'
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isVisitor ? 'items-start' : 'items-end'}`}
                    >
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mb-1">
                        {isVisitor ? (
                          <>
                            <User className="w-3 h-3" /> Visitor
                          </>
                        ) : isOwner ? (
                          <>
                            <ShieldCheck className="w-3 h-3 text-emerald-500" /> Portfolio Owner
                          </>
                        ) : (
                          <>
                            <Bot className="w-3 h-3 text-indigo-500" /> AI Assistant
                          </>
                        )}
                        <span>• {new Date(m.created_at).toLocaleTimeString()}</span>
                      </div>
                      <div
                        className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm whitespace-pre-wrap ${
                          isVisitor
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                            : isOwner
                              ? 'bg-emerald-600 text-white'
                              : 'bg-indigo-600 text-white'
                        }`}
                      >
                        {m.content}
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Owner Reply */}
              <form
                onSubmit={handleSendReply}
                className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write a reply as portfolio owner..."
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                />
                <button
                  type="submit"
                  disabled={sendingReply || !replyText.trim()}
                  className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Send className="w-4 h-4" />
                  Send
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Conversation"
        message="Are you sure you want to permanently delete this conversation and all its messages?"
        confirmLabel="Delete"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
