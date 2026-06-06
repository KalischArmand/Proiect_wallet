'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({ email: '', username: '', password: '', full_name: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      const { data } = await api.post('/auth/register', form);
      localStorage.setItem('token', data.token);
      localStorage.setItem('user', JSON.stringify(data.user));
      router.push('/dashboard');
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Eroare la înregistrare');
    } finally { setLoading(false); }
  };

  const fields = [
    { key: 'full_name', label: 'Nume complet', type: 'text', placeholder: 'Ion Popescu' },
    { key: 'username', label: 'Username', type: 'text', placeholder: 'ionpopescu' },
    { key: 'email', label: 'Email', type: 'email', placeholder: 'ion@exemplu.com' },
    { key: 'password', label: 'Parolă', type: 'password', placeholder: '••••••••' },
  ];

  return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center p-4">
      <div className="bg-gray-900 rounded-2xl p-8 w-full max-w-md border border-gray-800">
        <div className="text-center mb-8">
          <div className="w-12 h-12 bg-purple-600 rounded-xl flex items-center justify-center text-xl font-bold mx-auto mb-3">M</div>
          <h1 className="text-2xl font-bold text-white">MetaMax</h1>
          <p className="text-gray-400 text-sm mt-1">Creează cont nou</p>
        </div>
        {error && <div className="bg-red-900/40 border border-red-700 text-red-300 px-4 py-3 rounded-lg mb-4 text-sm">{error}</div>}
        <form onSubmit={handleSubmit} className="space-y-4">
          {fields.map(({ key, label, type, placeholder }) => (
            <div key={key}>
              <label className="text-gray-300 text-sm block mb-1">{label}</label>
              <input type={type} value={form[key as keyof typeof form]}
                onChange={e => setForm({...form, [key]: e.target.value})}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-purple-500"
                placeholder={placeholder} required />
            </div>
          ))}
          <button type="submit" disabled={loading}
            className="w-full bg-purple-600 hover:bg-purple-700 text-white font-semibold py-3 rounded-lg transition disabled:opacity-50">
            {loading ? 'Se creează contul...' : 'Creează cont'}
          </button>
        </form>
        <p className="text-center text-gray-400 mt-4 text-sm">
          Ai deja cont? <a href="/login" className="text-purple-400 hover:text-purple-300">Autentifică-te</a>
        </p>
      </div>
    </div>
  );
}