import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Shield, ShieldCheck, ShieldAlert, Trash2 } from 'lucide-react'

interface User {
  id: string
  email: string
  full_name: string
  role: 'Developer' | 'Admin' | 'Viewer'
  created_at: string
}

interface CurrentUser {
  id: string
  role: 'Developer' | 'Admin' | 'Viewer'
}

export default function UserManagement() {
  const navigate = useNavigate()
  const [users, setUsers] = useState<User[]>([])
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    const fetchData = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      
      if (!session) {
        navigate('/login')
        return
      }

      // Get current user's role
      const { data: currentUserData } = await supabase
        .from('users')
        .select('id, role')
        .eq('id', session.user.id)
        .single()

      if (currentUserData) {
        setCurrentUser(currentUserData)
        
        // Only Developers and Admins can access this page
        if (currentUserData.role === 'Viewer') {
          navigate('/dashboard')
          return
        }
      }

      // Fetch all users
      const { data: usersData, error } = await supabase
        .from('users')
        .select('*')
        .order('created_at', { ascending: false })

      if (error) {
        setError(error.message)
      } else {
        setUsers(usersData || [])
      }
      
      setLoading(false)
    }

    fetchData()
  }, [navigate])

  const updateRole = async (userId: string, newRole: 'Developer' | 'Admin' | 'Viewer') => {
    setError('')
    setSuccess('')

    const { error } = await supabase
      .from('users')
      .update({ role: newRole })
      .eq('id', userId)

    if (error) {
      setError(error.message)
    } else {
      setSuccess('Role updated successfully')
      setUsers(users.map(u => u.id === userId ? { ...u, role: newRole } : u))
    }
  }

  const deleteUser = async (userId: string, userName: string) => {
    if (!confirm(`Are you sure you want to delete ${userName}? This cannot be undone.`)) {
      return
    }

    setError('')
    setSuccess('')

    const { error } = await supabase
      .from('users')
      .delete()
      .eq('id', userId)

    if (error) {
      setError(error.message)
    } else {
      setSuccess('User deleted successfully')
      setUsers(users.filter(u => u.id !== userId))
    }
  }

  const getRoleIcon = (role: string) => {
    switch (role) {
      case 'Developer': return <ShieldAlert className="text-purple-600" size={20} />
      case 'Admin': return <ShieldCheck className="text-blue-600" size={20} />
      default: return <Shield className="text-gray-400" size={20} />
    }
  }

  const getRoleBadgeClass = (role: string) => {
    switch (role) {
      case 'Developer': return 'bg-purple-100 text-purple-800'
      case 'Admin': return 'bg-blue-100 text-blue-800'
      default: return 'bg-gray-100 text-gray-800'
    }
  }

  const canModifyUser = (targetUser: User) => {
    if (!currentUser) return false
    if (currentUser.id === targetUser.id) return false // Can't modify self
    if (currentUser.role === 'Developer') return true // Developers can modify anyone
    if (currentUser.role === 'Admin' && targetUser.role !== 'Developer') return true // Admins can modify non-developers
    return false
  }

  const canDeleteUser = (targetUser: User) => {
    if (!currentUser) return false
    if (currentUser.id === targetUser.id) return false // Can't delete self
    if (currentUser.role === 'Developer') return true // Only developers can delete
    return false
  }

  const getAvailableRoles = (_targetUser: User): ('Developer' | 'Admin' | 'Viewer')[] => {
    if (!currentUser) return []
    if (currentUser.role === 'Developer') return ['Developer', 'Admin', 'Viewer']
    if (currentUser.role === 'Admin') return ['Admin', 'Viewer'] // Admins can't promote to Developer
    return []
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
          <div className="flex items-center gap-4">
            <button onClick={() => navigate('/dashboard')} className="text-gray-600 hover:text-gray-800">
              <ArrowLeft size={24} />
            </button>
            <h1 className="text-xl font-bold text-blue-600">User Management</h1>
          </div>
          <span className={`px-3 py-1 rounded-full text-sm ${getRoleBadgeClass(currentUser?.role || '')}`}>
            {currentUser?.role}
          </span>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 py-8">
        {error && (
          <div className="bg-red-50 text-red-600 px-4 py-3 rounded-lg mb-6">
            {error}
          </div>
        )}
        
        {success && (
          <div className="bg-green-50 text-green-600 px-4 py-3 rounded-lg mb-6">
            {success}
          </div>
        )}

        <div className="bg-white rounded-lg shadow overflow-hidden">
          <table className="w-full">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">User</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Role</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Joined</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {users.map((user) => (
                <tr key={user.id} className={user.id === currentUser?.id ? 'bg-blue-50' : ''}>
                  <td className="px-6 py-4">
                    <div>
                      <div className="font-medium text-gray-900">{user.full_name}</div>
                      <div className="text-sm text-gray-500">{user.email}</div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      {getRoleIcon(user.role)}
                      <span className={`px-2 py-1 rounded-full text-xs ${getRoleBadgeClass(user.role)}`}>
                        {user.role}
                      </span>
                      {user.id === currentUser?.id && (
                        <span className="text-xs text-gray-400">(You)</span>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-500">
                    {new Date(user.created_at).toLocaleDateString()}
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      {canModifyUser(user) && (
                        <select
                          value={user.role}
                          onChange={(e) => updateRole(user.id, e.target.value as 'Developer' | 'Admin' | 'Viewer')}
                          className="text-sm border border-gray-300 rounded px-2 py-1 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        >
                          {getAvailableRoles(user).map(role => (
                            <option key={role} value={role}>{role}</option>
                          ))}
                        </select>
                      )}
                      {canDeleteUser(user) && (
                        <button
                          onClick={() => deleteUser(user.id, user.full_name)}
                          className="text-red-600 hover:text-red-800 p-1"
                          title="Delete user"
                        >
                          <Trash2 size={18} />
                        </button>
                      )}
                      {!canModifyUser(user) && !canDeleteUser(user) && (
                        <span className="text-gray-400 text-sm">No actions available</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-6 bg-blue-50 border border-blue-200 rounded-lg p-4">
          <h3 className="font-medium text-blue-800 mb-2">Role Permissions</h3>
          <ul className="text-sm text-blue-700 space-y-1">
            <li><strong>Developer:</strong> Full access. Can manage all users and roles.</li>
            <li><strong>Admin:</strong> Can manage Viewers and Admins. Cannot modify Developers.</li>
            <li><strong>Viewer:</strong> Read-only access. Cannot manage users.</li>
          </ul>
        </div>
      </main>
    </div>
  )
}