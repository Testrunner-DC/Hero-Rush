/**
 * ProfileEditor — 编辑昵称和简介的 Modal
 *
 * Props: { open, profile: { nickname, bio }, onSave, onClose }
 */

import { useLocale } from '../i18n/locale';
import { useState, useCallback, useEffect } from 'react';

interface ProfileEditorProps {
  open: boolean;
  profile: { nickname: string; bio: string };
  onSave: (data: { nickname: string; bio: string }) => void;
  onClose: () => void;
}

export default function ProfileEditor({ open, profile, onSave, onClose }: ProfileEditorProps) {
  const { t } = useLocale();
  const [nickname, setNickname] = useState(profile.nickname);
  const [bio, setBio] = useState(profile.bio);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setNickname(profile.nickname);
      setBio(profile.bio);
    }
  }, [open, profile.nickname, profile.bio]);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nickname.trim()) return;
    setSubmitting(true);
    try {
      onSave({ nickname: nickname.trim(), bio: bio.trim() });
    } finally {
      setSubmitting(false);
    }
  }, [nickname, bio, onSave]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 w-full max-w-sm max-h-[95dvh] overflow-y-auto mx-4 bg-white rounded-xl border border-stone-200 shadow-xl animate-slideUp">
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100">
          <h2 className="text-base font-bold text-stone-800">{t('Edit profile', '编辑资料', 'แก้ไขโปรไฟล์')}</h2>
          <button
            onClick={onClose}
            aria-label={t('Close', '关闭', 'ปิด')}
            className="w-7 h-7 rounded-full bg-stone-100 text-stone-400 hover:bg-stone-200 hover:text-stone-600 transition flex items-center justify-center"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label htmlFor="profile-nickname" className="block text-xs font-medium text-stone-500 mb-1">{t('Nickname', '昵称', 'ชื่อเล่น')}</label>
            <input
              type="text"
              id="profile-nickname"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder={t('Your in-game name', '你的游戏昵称', 'ชื่อที่ใช้ในเกม')}
              className="auth-input"
              maxLength={30}
            />
          </div>

          <div>
            <label htmlFor="profile-bio" className="block text-xs font-medium text-stone-500 mb-1">{t('Bio', '简介', 'แนะนำตัว')}</label>
            <textarea
              id="profile-bio"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder={t('Tell us about yourself…', '介绍一下自己…', 'เล่าเรื่องของคุณสักหน่อย…')}
              className="auth-input resize-none"
              rows={3}
              maxLength={200}
            />
          </div>

          <button type="submit" disabled={submitting || !nickname.trim()} className="auth-btn">
            {submitting ? t('Saving…', '保存中…', 'กำลังบันทึก…') : t('Save', '保存', 'บันทึก')}
          </button>
        </form>
      </div>
    </div>
  );
}
