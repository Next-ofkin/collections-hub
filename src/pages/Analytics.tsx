import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useNavigate } from 'react-router-dom'

interface Loan {
  id: string
  customer_name: string
  loan_amount: number
  outstanding_balance: number
  due_date: string
  status: 'Active' | 'Settled' | 'Closed'
  created_at: string
}

interface Notification {
  id: string
  type: 'SMS' | 'Email'
  status: 'Sent' | 'Failed'
  created_at: string
}

export default function Analytics() {
  const navigate = useNavigate()
  const [loans, setLoans] = useState<Loan[]>([])
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchData()
  }, [navigate])

  const fetchData = async () => {
    const { data: { session } } = await supabase.auth.getSession()

    if (!session) {
      navigate('/login')
      return
    }

    // Fetch all loans
    const { data: loansData } = await supabase
      .from('loans')
      .select('*')
      .order('created_at', { ascending: false })

    if (loansData) {
      setLoans(loansData)
    }

    // Fetch notifications
    const { data: notifData } = await supabase
      .from('notifications')
      .select('id, type, status, created_at')
      .order('created_at', { ascending: false })

    if (notifData) {
      setNotifications(notifData)
    }

    setLoading(false)
  }

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency: 'NGN',
      minimumFractionDigits: 0,
    }).format(amount)
  }

  // Calculate stats
  const stats = {
    totalLoans: loans.length,
    activeLoans: loans.filter(l => l.status === 'Active').length,
    settledLoans: loans.filter(l => l.status === 'Settled').length,
    closedLoans: loans.filter(l => l.status === 'Closed').length,
    totalLoanAmount: loans.reduce((sum, l) => sum + l.loan_amount, 0),
    totalOutstanding: loans.reduce((sum, l) => sum + l.outstanding_balance, 0),
    totalCollected: loans.reduce((sum, l) => sum + (l.loan_amount - l.outstanding_balance), 0),
    overdueLoans: loans.filter(l => l.status === 'Active' && new Date(l.due_date) < new Date()).length,
    smsSent: notifications.filter(n => n.type === 'SMS' && n.status === 'Sent').length,
    emailSent: notifications.filter(n => n.type === 'Email' && n.status === 'Sent').length,
    failedNotifications: notifications.filter(n => n.status === 'Failed').length,
  }

  // Get overdue loans
  const overdueLoans = loans
    .filter(l => l.status === 'Active' && new Date(l.due_date) < new Date())
    .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())
    .slice(0, 10)

  // Calculate days overdue
  const getDaysOverdue = (dueDate: string) => {
    const due = new Date(dueDate)
    const today = new Date()
    const diff = Math.floor((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24))
    return diff
  }

  // Monthly data for charts
  const getMonthlyData = () => {
    const months: { [key: string]: { loans: number; amount: number; collected: number } } = {}
    
    // Last 6 months
    for (let i = 5; i >= 0; i--) {
      const date = new Date()
      date.setMonth(date.getMonth() - i)
      const key = date.toLocaleString('en-US', { month: 'short', year: '2-digit' })
      months[key] = { loans: 0, amount: 0, collected: 0 }
    }

    loans.forEach(loan => {
      const date = new Date(loan.created_at)
      const key = date.toLocaleString('en-US', { month: 'short', year: '2-digit' })
      if (months[key]) {
        months[key].loans++
        months[key].amount += loan.loan_amount
        months[key].collected += (loan.loan_amount - loan.outstanding_balance)
      }
    })

    return Object.entries(months).map(([month, data]) => ({
      month,
      ...data,
    }))
  }

  const monthlyData = getMonthlyData()
  const maxLoans = Math.max(...monthlyData.map(d => d.loans), 1)
  const maxAmount = Math.max(...monthlyData.map(d => d.amount), 1)

  // Status percentages for pie chart
  const statusData = [
    { label: 'Active', count: stats.activeLoans, color: '#22c55e', percent: (stats.activeLoans / stats.totalLoans * 100) || 0 },
    { label: 'Settled', count: stats.settledLoans, color: '#3b82f6', percent: (stats.settledLoans / stats.totalLoans * 100) || 0 },
    { label: 'Closed', count: stats.closedLoans, color: '#6b7280', percent: (stats.closedLoans / stats.totalLoans * 100) || 0 },
  ]

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center">
        <div className="text-gray-600">Loading analytics...</div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-100">
      <nav className="bg-white shadow">
        <div className="max-w-7xl mx-auto px-4 py-4 flex justify-between items-center">
          <div className="flex items-center gap-4">
            <button
              onClick={() => navigate('/dashboard')}
              className="text-gray-600 hover:text-gray-800"
            >
              ← Dashboard
            </button>
            <h1 className="text-xl font-bold text-blue-600">📊 Analytics</h1>
          </div>
          <button
            onClick={fetchData}
            className="text-gray-600 hover:text-blue-600 transition"
          >
            🔄 Refresh
          </button>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 py-8">
        {/* Summary Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-sm text-gray-500">Total Disbursed</p>
            <p className="text-2xl font-bold text-blue-600">{formatCurrency(stats.totalLoanAmount)}</p>
          </div>
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-sm text-gray-500">Total Collected</p>
            <p className="text-2xl font-bold text-green-600">{formatCurrency(stats.totalCollected)}</p>
          </div>
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-sm text-gray-500">Outstanding Balance</p>
            <p className="text-2xl font-bold text-orange-600">{formatCurrency(stats.totalOutstanding)}</p>
          </div>
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-sm text-gray-500">Collection Rate</p>
            <p className="text-2xl font-bold text-purple-600">
              {stats.totalLoanAmount > 0 
                ? ((stats.totalCollected / stats.totalLoanAmount) * 100).toFixed(1) 
                : 0}%
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          {/* Loan Status Distribution */}
          <div className="bg-white rounded-lg shadow p-6">
            <h3 className="text-lg font-semibold text-gray-800 mb-4">📊 Loan Status Distribution</h3>
            
            {/* Simple Pie Chart Visualization */}
            <div className="flex items-center gap-8">
              <div className="relative w-40 h-40">
                <svg viewBox="0 0 100 100" className="transform -rotate-90">
                  {(() => {
                    let accumulated = 0
                    return statusData.map((item, index) => {
                      const startAngle = accumulated * 3.6
                      accumulated += item.percent
                      const endAngle = accumulated * 3.6
                      
                      const start = polarToCartesian(50, 50, 40, startAngle)
                      const end = polarToCartesian(50, 50, 40, endAngle)
                      const largeArc = item.percent > 50 ? 1 : 0
                      
                      if (item.percent === 0) return null
                      
                      return (
                        <path
                          key={index}
                          d={`M 50 50 L ${start.x} ${start.y} A 40 40 0 ${largeArc} 1 ${end.x} ${end.y} Z`}
                          fill={item.color}
                          stroke="white"
                          strokeWidth="1"
                        />
                      )
                    })
                  })()}
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="text-center">
                    <p className="text-2xl font-bold text-gray-800">{stats.totalLoans}</p>
                    <p className="text-xs text-gray-500">Total</p>
                  </div>
                </div>
              </div>
              
              <div className="flex-1 space-y-3">
                {statusData.map((item, index) => (
                  <div key={index} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-4 h-4 rounded" style={{ backgroundColor: item.color }} />
                      <span className="text-gray-700">{item.label}</span>
                    </div>
                    <div className="text-right">
                      <span className="font-semibold text-gray-800">{item.count}</span>
                      <span className="text-gray-500 text-sm ml-2">({item.percent.toFixed(1)}%)</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Notification Stats */}
          <div className="bg-white rounded-lg shadow p-6">
            <h3 className="text-lg font-semibold text-gray-800 mb-4">📬 Notification Summary</h3>
            
            <div className="grid grid-cols-2 gap-4 mb-6">
              <div className="bg-blue-50 rounded-lg p-4 text-center">
                <p className="text-3xl font-bold text-blue-600">{stats.smsSent}</p>
                <p className="text-sm text-blue-700">📱 SMS Sent</p>
              </div>
              <div className="bg-purple-50 rounded-lg p-4 text-center">
                <p className="text-3xl font-bold text-purple-600">{stats.emailSent}</p>
                <p className="text-sm text-purple-700">✉️ Emails Sent</p>
              </div>
            </div>
            
            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-gray-600">Total Notifications</span>
                <span className="font-semibold">{notifications.length}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-600">Success Rate</span>
                <span className="font-semibold text-green-600">
                  {notifications.length > 0 
                    ? (((notifications.length - stats.failedNotifications) / notifications.length) * 100).toFixed(1)
                    : 0}%
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-600">Failed</span>
                <span className="font-semibold text-red-600">{stats.failedNotifications}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Monthly Trends - Bar Chart */}
        <div className="bg-white rounded-lg shadow p-6 mb-8">
          <h3 className="text-lg font-semibold text-gray-800 mb-4">📈 Monthly Loan Trends</h3>
          
          <div className="flex items-end gap-4 h-48">
            {monthlyData.map((item, index) => (
              <div key={index} className="flex-1 flex flex-col items-center">
                <div className="w-full flex flex-col items-center justify-end h-40">
                  {/* Loan Count Bar */}
                  <div 
                    className="w-8 bg-blue-500 rounded-t transition-all duration-300 hover:bg-blue-600"
                    style={{ height: `${(item.loans / maxLoans) * 100}%`, minHeight: item.loans > 0 ? '8px' : '0' }}
                    title={`${item.loans} loans`}
                  />
                </div>
                <p className="text-xs text-gray-500 mt-2">{item.month}</p>
                <p className="text-xs font-semibold text-gray-700">{item.loans}</p>
              </div>
            ))}
          </div>
          
          <div className="flex justify-center gap-6 mt-4 text-sm">
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 bg-blue-500 rounded" />
              <span className="text-gray-600">New Loans</span>
            </div>
          </div>
        </div>

        {/* Monthly Amount Chart */}
        <div className="bg-white rounded-lg shadow p-6 mb-8">
          <h3 className="text-lg font-semibold text-gray-800 mb-4">💰 Monthly Disbursement vs Collection</h3>
          
          <div className="flex items-end gap-4 h-48">
            {monthlyData.map((item, index) => (
              <div key={index} className="flex-1 flex flex-col items-center">
                <div className="w-full flex gap-1 items-end justify-center h-40">
                  {/* Disbursed Bar */}
                  <div 
                    className="w-4 bg-blue-500 rounded-t transition-all duration-300"
                    style={{ height: `${(item.amount / maxAmount) * 100}%`, minHeight: item.amount > 0 ? '4px' : '0' }}
                    title={`Disbursed: ${formatCurrency(item.amount)}`}
                  />
                  {/* Collected Bar */}
                  <div 
                    className="w-4 bg-green-500 rounded-t transition-all duration-300"
                    style={{ height: `${(item.collected / maxAmount) * 100}%`, minHeight: item.collected > 0 ? '4px' : '0' }}
                    title={`Collected: ${formatCurrency(item.collected)}`}
                  />
                </div>
                <p className="text-xs text-gray-500 mt-2">{item.month}</p>
              </div>
            ))}
          </div>
          
          <div className="flex justify-center gap-6 mt-4 text-sm">
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 bg-blue-500 rounded" />
              <span className="text-gray-600">Disbursed</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 bg-green-500 rounded" />
              <span className="text-gray-600">Collected</span>
            </div>
          </div>
        </div>

        {/* Overdue Loans Table */}
        <div className="bg-white rounded-lg shadow overflow-hidden">
          <div className="p-6 border-b">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-semibold text-gray-800">⚠️ Overdue Loans</h3>
              <span className="bg-red-100 text-red-800 px-3 py-1 rounded-full text-sm font-medium">
                {stats.overdueLoans} overdue
              </span>
            </div>
          </div>
          
          {overdueLoans.length === 0 ? (
            <div className="p-8 text-center text-gray-500">
              🎉 No overdue loans! Great job!
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Customer</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Outstanding</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Due Date</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Days Overdue</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {overdueLoans.map((loan) => (
                    <tr key={loan.id} className="hover:bg-gray-50">
                      <td className="px-4 py-4 font-medium text-gray-800">{loan.customer_name}</td>
                      <td className="px-4 py-4 text-orange-600 font-semibold">
                        {formatCurrency(loan.outstanding_balance)}
                      </td>
                      <td className="px-4 py-4 text-gray-600">
                        {new Date(loan.due_date).toLocaleDateString('en-NG')}
                      </td>
                      <td className="px-4 py-4">
                        <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                          getDaysOverdue(loan.due_date) > 30 
                            ? 'bg-red-100 text-red-800'
                            : getDaysOverdue(loan.due_date) > 7
                            ? 'bg-orange-100 text-orange-800'
                            : 'bg-yellow-100 text-yellow-800'
                        }`}>
                          {getDaysOverdue(loan.due_date)} days
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        <button
                          onClick={() => navigate(`/loans/${loan.id}`)}
                          className="text-blue-600 hover:text-blue-800 text-sm font-medium"
                        >
                          View →
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

// Helper function for pie chart
function polarToCartesian(cx: number, cy: number, r: number, angle: number) {
  const rad = (angle * Math.PI) / 180
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  }
}