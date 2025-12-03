import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useNavigate } from 'react-router-dom'

interface UserProfile {
  full_name: string
  email: string
  role: 'Developer' | 'Admin' | 'Viewer'
}

interface Stats {
  totalLoans: number
  activeLoans: number
  remindersSent: number
}

export default function Dashboard() {
  const navigate = useNavigate()
  const [user, setUser] = useState<UserProfile | null>(null)
  const [stats, setStats] = useState<Stats>({ totalLoans: 0, activeLoans: 0, remindersSent: 0 })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchData = async () => {
      const { data: { session } } = await supabase.auth.getSession()

      if (!session) {
        navigate('/login')
        return
      }

      // Get user profile
      const { data: userData, error } = await supabase
        .from('users')
        .select('full_name, email, role')
        .eq('id', session.user.id)
        .single()

      if (error) {
        console.error('Error fetching user:', error)
      } else {
        setUser(userData)
      }

      // Get loan stats
      const { data: loansData } = await supabase
        .from('loans')
        .select('status')

      if (loansData) {
        setStats({
          totalLoans: loansData.length,
          activeLoans: loansData.filter(l => l.status === 'Active').length,
          remindersSent: 0
        })
      }

      // Get reminders count
      const { count } = await supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'Sent')

      if (count) {
        setStats(prev => ({ ...prev, remindersSent: count }))
      }

      setLoading(false)
    }

    fetchData()
  }, [navigate])

  const handleLogout = async () => {
    await supabase.auth.signOut()
    navigate('/login')
  }

  const getRoleBadgeClass = (role: string) => {
    switch (role) {
      case 'Developer': return 'bg-purple-100 text-purple-800'
      case 'Admin': return 'bg-blue-100 text-blue-800'
      default: return 'bg-gray-100 text-gray-800'
    }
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
      <nav className="bg-white shadow">
        <div className="max-w-7xl mx-auto px-4 py-4 flex justify-between items-center">
          <h1 className="text-xl font-bold text-blue-600">NOLT Dashboard</h1>
          <div className="flex items-center gap-6">
            <button
              onClick={() => navigate('/loans')}
              className="text-gray-600 hover:text-blue-600 font-medium transition"
            >
              📋 Loans
            </button>
            <button
              onClick={() => navigate('/notifications')}
              className="text-gray-600 hover:text-blue-600 font-medium transition"
            >
              📬 Notifications
            </button>
            {(user?.role === 'Developer' || user?.role === 'Admin') && (
              <>
                <button
                  onClick={() => navigate('/templates')}
                  className="text-gray-600 hover:text-blue-600 font-medium transition"
                >
                  📝 Templates
                </button>
                <button
                  onClick={() => navigate('/users')}
                  className="text-gray-600 hover:text-blue-600 font-medium transition"
                >
                  👥 Users
                </button>
                <button
                  onClick={() => navigate('/settings')}
                  className="text-gray-600 hover:text-blue-600 font-medium transition"
                >
                  ⚙️ Settings
                </button>
                <button
                  onClick={() => navigate('/analytics')}
                  className="text-gray-600 hover:text-blue-600 font-medium transition"
                >
                  📊 Analytics
                </button>
              </>
            )}
            <button
              onClick={handleLogout}
              className="text-gray-600 hover:text-red-600 font-medium transition"
            >
              Logout
            </button>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 py-8">
        <div className="bg-white rounded-lg shadow p-6">
          <h2 className="text-2xl font-bold text-gray-800 mb-4">
            Welcome, {user?.full_name}!
          </h2>
          <div className="space-y-2">
            <p className="text-gray-600">
              <span className="font-medium">Email:</span> {user?.email}
            </p>
            <p className="text-gray-600">
              <span className="font-medium">Role:</span>{' '}
              <span className={`px-2 py-1 rounded-full text-sm ${getRoleBadgeClass(user?.role || '')}`}>
                {user?.role}
              </span>
            </p>
          </div>
        </div>

        <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div
            className="bg-white rounded-lg shadow p-6 cursor-pointer hover:shadow-lg transition"
            onClick={() => navigate('/loans')}
          >
            <h3 className="text-lg font-semibold text-gray-800 mb-2">Total Loans</h3>
            <p className="text-3xl font-bold text-blue-600">{stats.totalLoans}</p>
          </div>
          <div
            className="bg-white rounded-lg shadow p-6 cursor-pointer hover:shadow-lg transition"
            onClick={() => navigate('/loans')}
          >
            <h3 className="text-lg font-semibold text-gray-800 mb-2">Active Loans</h3>
            <p className="text-3xl font-bold text-green-600">{stats.activeLoans}</p>
          </div>
          <div
            className="bg-white rounded-lg shadow p-6 cursor-pointer hover:shadow-lg transition"
            onClick={() => navigate('/notifications')}
          >
            <h3 className="text-lg font-semibold text-gray-800 mb-2">Reminders Sent</h3>
            <p className="text-3xl font-bold text-orange-600">{stats.remindersSent}</p>
          </div>
        </div>

        <div className="mt-8">
          <h3 className="text-lg font-semibold text-gray-800 mb-4">Quick Actions</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <button
              onClick={() => navigate('/loans')}
              className="bg-white rounded-lg shadow p-6 text-left hover:shadow-lg transition border-l-4 border-green-600"
            >
              <h4 className="text-lg font-semibold text-gray-800">📋 View Loans</h4>
              <p className="text-gray-500 text-sm mt-1">Manage all loan records</p>
            </button>
            {(user?.role === 'Developer' || user?.role === 'Admin') && (
              <>
                <button
                  onClick={() => navigate('/loans/new')}
                  className="bg-white rounded-lg shadow p-6 text-left hover:shadow-lg transition border-l-4 border-blue-600"
                >
                  <h4 className="text-lg font-semibold text-gray-800">➕ Add New Loan</h4>
                  <p className="text-gray-500 text-sm mt-1">Create a new loan record</p>
                </button>
                <button
                  onClick={() => navigate('/users')}
                  className="bg-white rounded-lg shadow p-6 text-left hover:shadow-lg transition border-l-4 border-purple-600"
                >
                  <h4 className="text-lg font-semibold text-gray-800">👥 User Management</h4>
                  <p className="text-gray-500 text-sm mt-1">Manage users and roles</p>
                </button>
                <button
                  onClick={() => navigate('/templates')}
                  className="bg-white rounded-lg shadow p-6 text-left hover:shadow-lg transition border-l-4 border-green-600"
                >
                  <h4 className="text-lg font-semibold text-gray-800">📝 Message Templates</h4>
                  <p className="text-gray-500 text-sm mt-1">Manage SMS & Email templates</p>
                </button>
                <button
                  onClick={() => navigate('/notifications')}
                  className="bg-white rounded-lg shadow p-6 text-left hover:shadow-lg transition border-l-4 border-purple-600"
                >
                  <h4 className="text-lg font-semibold text-gray-800">📬 Notification History</h4>
                  <p className="text-gray-500 text-sm mt-1">View sent SMS & Emails</p>
                </button>
                <button
                  onClick={() => navigate('/settings')}
                  className="bg-white rounded-lg shadow p-6 text-left hover:shadow-lg transition border-l-4 border-orange-600"
                >
                  <h4 className="text-lg font-semibold text-gray-800">⚙️ Settings</h4>
                  <p className="text-gray-500 text-sm mt-1">Configure reminders & preferences</p>
                </button>
                <button
                  onClick={() => navigate('/analytics')}
                  className="bg-white rounded-lg shadow p-6 text-left hover:shadow-lg transition border-l-4 border-indigo-600"
                >
                  <h4 className="text-lg font-semibold text-gray-800">📊 Analytics</h4>
                  <p className="text-gray-500 text-sm mt-1">View charts & reports</p>
                </button>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  )
}