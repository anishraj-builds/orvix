import React, { useState } from 'react';
import { AVATAR_PRESETS, AvatarConfig, AvatarSvg, parseAvatarConfig } from './AvatarSvg.tsx';
import { apiFetch } from '../lib/api.ts';
import { Shuffle, Check } from 'lucide-react';

interface AvatarStudioProps {
  initialNickname: string;
  initialDesignation: string;
  initialAvatarJson?: string | null;
  initialSkills?: string[];
  onSaved: () => void;
  onCancel?: () => void;
}

const COLOR_SWATCHES = ['#FFF21A', '#A66BFF', '#FAFAF7', '#7C3AED', '#171717', '#252525'];

export const AvatarStudio: React.FC<AvatarStudioProps> = ({
  initialNickname,
  initialDesignation,
  initialAvatarJson,
  initialSkills = [],
  onSaved,
  onCancel,
}) => {
  const [config, setConfig] = useState<AvatarConfig>(() => parseAvatarConfig(initialAvatarJson));
  const [nickname, setNickname] = useState(initialNickname);
  const [designation, setDesignation] = useState(initialDesignation);
  const [skillsInput, setSkillsInput] = useState(initialSkills.join(', '));
  const [availability, setAvailability] = useState('Available');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const randomize = () => {
    const pick = AVATAR_PRESETS[Math.floor(Math.random() * AVATAR_PRESETS.length)];
    setConfig({ ...pick });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const skills = skillsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await apiFetch('/api/profile/avatar', {
        method: 'PUT',
        body: JSON.stringify({
          nickname,
          jobDesignation: designation,
          avatarConfig: config,
          skills,
          availabilityStatus: availability,
        }),
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="flex flex-col md:flex-row gap-6 items-start">
        <div className="flex flex-col items-center gap-3 p-6 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-lg w-full md:w-56 shrink-0">
          <AvatarSvg config={config} size={112} />
          <div className="text-center">
            <div className="font-semibold text-base">{nickname || 'Unnamed'}</div>
            <div className="text-xs text-[#737373] dark:text-[#A3A3A3]">
              {designation || 'Workspace Member'}
            </div>
          </div>
          <button
            type="button"
            onClick={randomize}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#E5E5E5] dark:border-[#363636] rounded-md hover:border-[#A66BFF]"
          >
            <Shuffle className="w-3.5 h-3.5" />
            Randomize
          </button>
        </div>

        <div className="flex-1 space-y-5 w-full">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5">
                Pseudonymous Nickname (unique in organization)
              </label>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                required
                placeholder="e.g. Atlas, Nova, Cipher"
                className="w-full px-3 py-2 text-sm bg-[#FFFFFF] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              />
              <p className="text-[11px] text-[#737373] mt-1">
                Avoid contact details, ID numbers, or privileged titles (admin, CEO).
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">
                Functional Designation
              </label>
              <input
                type="text"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="e.g. Systems Custodian"
                className="w-full px-3 py-2 text-sm bg-[#FFFFFF] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5">Skills (comma separated)</label>
              <input
                type="text"
                value={skillsInput}
                onChange={(e) => setSkillsInput(e.target.value)}
                placeholder="Databases, Compliance, Operations"
                className="w-full px-3 py-2 text-sm bg-[#FFFFFF] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Availability Status</label>
              <select
                value={availability}
                onChange={(e) => setAvailability(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#FFFFFF] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              >
                <option value="Available">Available</option>
                <option value="Busy">Busy</option>
                <option value="On Leave Soon">On Leave Soon</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-2">
              24 Expressive Presets
            </label>
            <div className="grid grid-cols-6 sm:grid-cols-8 gap-2">
              {AVATAR_PRESETS.map((preset) => (
                <button
                  key={preset.presetId}
                  type="button"
                  onClick={() => setConfig(preset)}
                  aria-label={`Avatar preset ${preset.presetId}`}
                  className={`p-1 rounded-md border transition-colors ${
                    config.presetId === preset.presetId
                      ? 'border-[#A66BFF] bg-[#EFE6FF] dark:bg-[#2D2244]'
                      : 'border-[#E5E5E5] dark:border-[#363636] hover:border-[#737373]'
                  }`}
                >
                  <AvatarSvg config={preset} size={32} className="mx-auto" />
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5">Primary Color</label>
              <div className="flex items-center gap-1.5">
                {COLOR_SWATCHES.slice(0, 4).map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setConfig({ ...config, primaryColor: hex })}
                    style={{ backgroundColor: hex }}
                    className={`w-6 h-6 rounded border ${
                      config.primaryColor === hex ? 'ring-2 ring-[#A66BFF]' : 'border-[#737373]'
                    }`}
                    aria-label={`Primary color ${hex}`}
                  />
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Expression</label>
              <select
                value={config.expression}
                onChange={(e) =>
                  setConfig({ ...config, expression: e.target.value as AvatarConfig['expression'] })
                }
                className="w-full px-2.5 py-1.5 text-xs bg-[#FFFFFF] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              >
                <option value="calm">Calm</option>
                <option value="focused">Focused</option>
                <option value="alert">Alert</option>
                <option value="curious">Curious</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Accessory</label>
              <select
                value={config.accessory}
                onChange={(e) =>
                  setConfig({ ...config, accessory: e.target.value as AvatarConfig['accessory'] })
                }
                className="w-full px-2.5 py-1.5 text-xs bg-[#FFFFFF] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              >
                <option value="visor">Visor</option>
                <option value="antenna">Antenna</option>
                <option value="halo">Halo</option>
                <option value="node">Side Nodes</option>
                <option value="none">None</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 text-xs text-[#DC2626] bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/30 rounded-md">
          {error}
        </div>
      )}

      <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#E5E5E5] dark:border-[#363636]">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs font-medium border border-[#E5E5E5] dark:border-[#363636] rounded-md"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold bg-[#FFF21A] text-[#171717] rounded-md hover:opacity-90 disabled:opacity-50"
        >
          <Check className="w-3.5 h-3.5" />
          {saving ? 'Saving Identity...' : 'Save Pseudonymous Profile'}
        </button>
      </div>
    </form>
  );
};
