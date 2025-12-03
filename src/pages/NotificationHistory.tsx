import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useNavigate } from 'react-router-dom'
import { Toast, useToast } from '../components/Toast'

interface Notification {
  id: string
  loan_id: string
  type: 'SMS' | 'Email'
  status: 'Sent' | 'Failed' | 'Pending'
  message_content: string
  sent_at: string | null
  delivery_status: string | null
  created_at: string
  loan?: {
    customer_name: string
    account_number: string
    phone_number: string
    email_address: string | null
  }
}

interface UserProfile {
  id: string
  role: 'Developer' | 'Admin' | 'Viewer'
}

export default function NotificationHistory() {
  const navigate = useNavigate()
  const toast = useToast()
  const [user, setUser] = useState<UserProfile | null>(null)
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [loading, setLoading] = useState(true)
  const [resending, setResending] = useState<string | null>(null)

  // Filters
  const [filterType, setFilterType] = useState<'all' | 'SMS' | 'Email'>('all')
  const [filterStatus, setFilterStatus] = useState<'all' | 'Sent' | 'Failed'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  // Pagination
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 20

  useEffect(() => {
    fetchData()
  }, [navigate])

  const fetchData = async () => {
    const { data: { session } } = await supabase.auth.getSession()

    if (!session) {
      navigate('/login')
      return
    }

    // Get user role
    const { data: userData } = await supabase
      .from('users')
      .select('id, role')
      .eq('id', session.user.id)
      .single()

    if (userData) {
      setUser(userData)
    }

    await loadNotifications()
    setLoading(false)
  }

  const loadNotifications = async () => {
    const { data, error } = await supabase
      .from('notifications')
      .select(`
        *,
        loan:loans (
          customer_name,
          account_number,
          phone_number,
          email_address
        )
      `)
      .order('created_at', { ascending: false })

    if (error) {
      console.error('Error loading notifications:', error)
      toast.error('Failed to load notifications')
    } else {
      setNotifications(data || [])
    }
  }

  const handleResend = async (notification: Notification) => {
    if (!notification.loan) {
      toast.error('Loan information not found')
      return
    }

    setResending(notification.id)

    try {
      const { data, error } = await supabase.functions.invoke('send-notification', {
        body: {
          type: notification.type.toLowerCase(),
          phone: notification.loan.phone_number,
          email: notification.loan.email_address,
          message: notification.message_content,
          subject: 'Loan Payment Reminder - NOLT Finance',
          htmlBody: notification.message_content,
        },
      })

      if (error) throw error

      if (data?.success) {
        // Update notification status
        await supabase
          .from('notifications')
          .update({
            status: 'Sent',
            sent_at: new Date().toISOString(),
            delivery_status: 'Resent successfully',
          })
          .eq('id', notification.id)

        toast.success(`${notification.type} resent successfully!`)
        await loadNotifications()
      } else {
        toast.error(data?.message || 'Failed to resend')
      }
    } catch (err) {
      console.error('Resend error:', err)
      toast.error('Failed to resend notification')
    }

    setResending(null)
  }

  // Filter notifications
  const filteredNotifications = notifications.filter(n => {
    // Type filter
    if (filterType !== 'all' && n.type !== filterType) return false

    // Status filter
    if (filterStatus !== 'all' && n.status !== filterStatus) return false

    // Search filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase()
      const customerName = n.loan?.customer_name?.toLowerCase() || ''
      const accountNumber = n.loan?.account_number?.toLowerCase() || ''
      const phone = n.loan?.phone_number?.toLowerCase() || ''
      if (!customerName.includes(query) && !accountNumber.includes(query) && !phone.includes(query)) {
        return false
      }
    }

    // Date filter
    if (dateFrom) {
      const fromDate = new Date(dateFrom)
      const notifDate = new Date(n.created_at)
      if (notifDate < fromDate) return false
    }

    if (dateTo) {
      const toDate = new Date(dateTo)
      toDate.setHours(23, 59, 59)
      const notifDate = new Date(n.created_at)
      if (notifDate > toDate) return false
    }

    return true
  })

  // Pagination
  const totalPages = Math.ceil(filteredNotifications.length / itemsPerPage)
  const paginatedNotifications = filteredNotifications.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  )

  // Stats
  const stats = {
    total: notifications.length,
    sent: notifications.filter(n => n.status === 'Sent').length,
    failed: notifications.filter(n => n.status === 'Failed').length,
    sms: notifications.filter(n => n.type === 'SMS').length,
    email: notifications.filter(n => n.type === 'Email').length,
  }

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleString('en-NG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  const clearFilters = () => {
    setFilterType('all')
    setFilterStatus('all')
    setSearchQuery('')
    setDateFrom('')
    setDateTo('')
    setCurrentPage(1)
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center">
        <div className="text-gray-600">Loading...</div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-100">
      <Toast toasts={toast.toasts} removeToast={toast.removeToast} />

      <nav className="bg-white shadow">
        <div className="max-w-7xl mx-auto px-4 py-4 flex justify-between items-center">
          <div className="flex items-center gap-4">
            <button
              onClick={() => navigate('/dashboard')}
              className="text-gray-600 hover:text-gray-800"
            >
              ← Dashboard
            </button>
            <h1 className="text-xl font-bold text-blue-600">📬 Notification History</h1>
          </div>
          <button
            onClick={loadNotifications}
            className="text-gray-600 hover:text-blue-600 transition"
          >
            🔄 Refresh
          </button>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 py-8">
        {/* Stats Cards */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6">
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-sm text-gray-500">Total Sent</p>
            <p className="text-2xl font-bold text-gray-800">{stats.total}</p>
          </div>
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-sm text-gray-500">Successful</p>
            <p className="text-2xl font-bold text-green-600">{stats.sent}</p>
          </div>
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-sm text-gray-500">Failed</p>
            <p className="text-2xl font-bold text-red-600">{stats.failed}</p>
          </div>
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-sm text-gray-500">SMS</p>
            <p className="text-2xl font-bold text-blue-600">{stats.sms}</p>
          </div>
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-sm text-gray-500">Emails</p>
            <p className="text-2xl font-bold text-purple-600">{stats.email}</p>
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white rounded-lg shadow p-4 mb-6">
          <div className="flex flex-wrap gap-4 items-end">
            {/* Search */}
            <div className="flex-1 min-w-[200px]">
              <label className="block text-sm font-medium text-gray-700 mb-1">Search</label>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                placeholder="Customer name, account, phone..."
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
              />
            </div>

            {/* Type Filter */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Type</label>
              <select
                value={filterType}
                onChange={(e) => { setFilterType(e.target.value as any); setCurrentPage(1); }}
                className="px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
              >
                <option value="all">All Types</option>
                <option value="SMS">📱 SMS</option>
                <option value="Email">✉️ Email</option>
              </select>
            </div>

            {/* Status Filter */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Status</label>
              <select
                value={filterStatus}
                onChange={(e) => { setFilterStatus(e.target.value as any); setCurrentPage(1); }}
                className="px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
              >
                <option value="all">All Status</option>
                <option value="Sent">✅ Sent</option>
                <option value="Failed">❌ Failed</option>
              </select>
            </div>

            {/* Date From */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">From</label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => { setDateFrom(e.target.value); setCurrentPage(1); }}
                className="px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
              />
            </div>

            {/* Date To */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">To</label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => { setDateTo(e.target.value); setCurrentPage(1); }}
                className="px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
              />
            </div>

            {/* Clear Filters */}
            <button
              onClick={clearFilters}
              className="px-4 py-2 text-gray-600 hover:text-gray-800 transition"
            >
              Clear
            </button>
          </div>
        </div>

        {/* Results Count */}
        <div className="mb-4 text-sm text-gray-600">
          Showing {paginatedNotifications.length} of {filteredNotifications.length} notifications
        </div>

        {/* Notifications Table */}
        <div className="bg-white rounded-lg shadow overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Customer
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Type
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Message
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Sent At
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {paginatedNotifications.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                      No notifications found
                    </td>
                  </tr>
                ) : (
                  paginatedNotifications.map((notification) => (
                    <tr key={notification.id} className="hover:bg-gray-50">
                      <td className="px-4 py-4">
                        <div>
                          <p className="font-medium text-gray-800">
                            {notification.loan?.customer_name || 'Unknown'}
                          </p>
                          <p className="text-sm text-gray-500">
                            {notification.loan?.account_number}
                          </p>
                          <p className="text-xs text-gray-400">
                            {notification.type === 'SMS' 
                              ? notification.loan?.phone_number 
                              : notification.loan?.email_address}
                          </p>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                          notification.type === 'SMS'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-purple-100 text-purple-800'
                        }`}>
                          {notification.type === 'SMS' ? '📱' : '✉️'} {notification.type}
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                          notification.status === 'Sent'
                            ? 'bg-green-100 text-green-800'
                            : notification.status === 'Failed'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-yellow-100 text-yellow-800'
                        }`}>
                          {notification.status === 'Sent' ? '✅' : notification.status === 'Failed' ? '❌' : '⏳'} {notification.status}
                        </span>
                        {notification.delivery_status && (
                          <p className="text-xs text-gray-500 mt-1 max-w-[150px] truncate" title={notification.delivery_status}>
                            {notification.delivery_status}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <p className="text-sm text-gray-600 max-w-[250px] truncate" title={notification.message_content}>
                          {notification.message_content?.substring(0, 60)}...
                        </p>
                      </td>
                      <td className="px-4 py-4 text-sm text-gray-600">
                        {notification.sent_at 
                          ? formatDate(notification.sent_at)
                          : formatDate(notification.created_at)}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex gap-2">
                          {notification.status === 'Failed' && (user?.role === 'Developer' || user?.role === 'Admin') && (
                            <button
                              onClick={() => handleResend(notification)}
                              disabled={resending === notification.id}
                              className="text-blue-600 hover:text-blue-800 text-sm font-medium disabled:opacity-50"
                            >
                              {resending === notification.id ? '⏳ Resending...' : '🔄 Resend'}
                            </button>
                          )}
                          <button
                            onClick={() => navigate(`/loans/${notification.loan_id}`)}
                            className="text-gray-600 hover:text-gray-800 text-sm"
                          >
                            View Loan
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="bg-gray-50 px-4 py-3 flex items-center justify-between border-t">
              <div className="text-sm text-gray-600">
                Page {currentPage} of {totalPages}
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1 border border-gray-300 rounded text-sm disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-100"
                >
                  Previous
                </button>
                {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                  let pageNum
                  if (totalPages <= 5) {
                    pageNum = i + 1
                  } else if (currentPage <= 3) {
                    pageNum = i + 1
                  } else if (currentPage >= totalPages - 2) {
                    pageNum = totalPages - 4 + i
                  } else {
                    pageNum = currentPage - 2 + i
                  }
                  return (
                    <button
                      key={pageNum}
                      onClick={() => setCurrentPage(pageNum)}
                      className={`px-3 py-1 border rounded text-sm ${
                        currentPage === pageNum
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'border-gray-300 hover:bg-gray-100'
                      }`}
                    >
                      {pageNum}
                    </button>
                  )
                })}
                <button
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1 border border-gray-300 rounded text-sm disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-100"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}