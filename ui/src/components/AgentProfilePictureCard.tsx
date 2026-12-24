import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, FolderOpen, ImageOff, LoaderCircle, Trash2 } from "lucide-react";
import { resolveAgentAppearance, type AgentAppearance, type AgentAvatarShape } from "@paperclipai/shared";
import { agentsApi } from "@/api/agents";
import { DEFAULT_AGENT_AVATAR_SHAPE } from "@/lib/agent-avatar-shape";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AgentAvatar } from "@/components/AgentAvatar";
import { AgentProfilePictureEditor } from "@/components/AgentProfilePictureEditor";

export interface AgentProfilePictureCardAgent {
  id: string;
  name: string;
  status: string;
  appearance?: AgentAppearance | null;
}

const ACCEPTED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;

export function AgentProfilePictureCard({ agent, companyId }: { agent: AgentProfilePictureCardAgent; companyId: string }) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [folderOpen, setFolderOpen] = useState(false);
  const [editor, setEditor] = useState<{ src: string; title: string; objectUrl?: string } | null>(null);
  const hasCustomAvatar = Boolean(agent.appearance?.customAvatarAssetId);
  const readOnly = agent.status === "terminated" || agent.status === "pending_approval";

  // Revoke the previous upload's object URL only when a new editor session
  // replaces it (or on unmount), never while the editor is displaying it.
  const previousObjectUrlRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (previousObjectUrlRef.current && previousObjectUrlRef.current !== editor?.objectUrl) {
      URL.revokeObjectURL(previousObjectUrlRef.current);
    }
    previousObjectUrlRef.current = editor?.objectUrl;
  }, [editor]);
  useEffect(() => () => { if (previousObjectUrlRef.current) URL.revokeObjectURL(previousObjectUrlRef.current); }, []);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.agents.detail(agent.id) });
    queryClient.invalidateQueries({ queryKey: queryKeys.agents.list(companyId) });
  };

  const saveAvatar = useMutation({
    mutationFn: (imageBase64: string | null) => agentsApi.setAvatar(companyId, agent.id, imageBase64),
    onSuccess: () => { setError(null); invalidate(); },
    onError: (err) => setError(err instanceof Error ? err.message : "Could not update the profile picture"),
  });

  const currentShape = resolveAgentAppearance(agent.appearance, agent.id).avatarShape ?? DEFAULT_AGENT_AVATAR_SHAPE;

  // Shape is decided in the crop editor: upload first, then persist the
  // shape — a failed upload must leave both picture and shape unchanged.
  const handleEditorSave = async (imageBase64: string, avatarShape: AgentAvatarShape) => {
    setEditor(null);
    try {
      const uploaded = await saveAvatar.mutateAsync(imageBase64);
      // Build the shape PATCH from the upload response, not the stale
      // pre-upload agent state: spreading the old appearance would drop
      // (or revert) the just-uploaded customAvatarAssetId and wipe the
      // picture the user just saved.
      await agentsApi.update(agent.id, {
        appearance: { ...uploaded.appearance, avatarShape },
      }, companyId);
      invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the profile picture");
    }
  };

  const folderQuery = useQuery({
    queryKey: ["agent-profile-pictures", companyId],
    queryFn: () => agentsApi.listProfilePictures(companyId),
    enabled: folderOpen,
  });

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (!ACCEPTED_TYPES.has(file.type)) {
      setError("Use a PNG, JPEG, or WebP image");
      return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setError("Image exceeds the 10 MiB source limit");
      return;
    }
    setError(null);
    const objectUrl = URL.createObjectURL(file);
    setEditor({ src: objectUrl, title: "Crop profile picture", objectUrl });
  };

  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-4">
        <AgentAvatar agent={agent} size={96} label={`${agent.name} profile picture`} />
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="text-sm font-semibold">Profile picture</h3>
          <p className="text-sm text-muted-foreground">
            {hasCustomAvatar
              ? "A custom picture is set. Upload a new one or pick from your picture folder to replace it."
              : "No custom picture yet — the Paperclip character is shown instead."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="Upload profile picture"
            className="hidden"
            disabled={readOnly || saveAvatar.isPending}
            onChange={(event) => { handleFile(event.target.files?.[0]); event.target.value = ""; }}
          />
          <Button type="button" variant="secondary" disabled={readOnly || saveAvatar.isPending}
            onClick={() => fileInputRef.current?.click()}>
            <Camera className="size-4" /> Upload photo
          </Button>
          <Button type="button" variant="outline" disabled={readOnly || saveAvatar.isPending}
            onClick={() => setFolderOpen((open) => !open)}>
            <FolderOpen className="size-4" /> {folderOpen ? "Hide folder" : "Choose from folder"}
          </Button>
          {hasCustomAvatar && (
            <Button type="button" variant="outline" disabled={readOnly || saveAvatar.isPending}
              onClick={() => saveAvatar.mutate(null)}>
              {saveAvatar.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              Remove
            </Button>
          )}
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {readOnly && <p className="text-sm text-muted-foreground">Profile pictures cannot be changed while this agent is {agent.status}.</p>}

      {folderOpen && (
        <div className="space-y-3 border-t pt-4">
          {folderQuery.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading picture folder…</p>}
          {folderQuery.isError && <p role="alert" className="text-sm text-destructive">Could not load the picture folder.</p>}
          {folderQuery.data && !folderQuery.data.configured && (
            <p className="text-sm text-muted-foreground">
              No picture folder is configured yet. Set one in{" "}
              <a href="/company/settings" className="font-medium text-foreground underline underline-offset-2">Settings → General → Agent profile picture folder</a>.
            </p>
          )}
          {folderQuery.data?.configured && !folderQuery.data.dirExists && (
            <p role="alert" className="text-sm text-destructive">The configured picture folder does not exist on the server.</p>
          )}
          {folderQuery.data?.configured && folderQuery.data.dirExists && folderQuery.data.files.length === 0 && (
            <p className="text-sm text-muted-foreground">The folder is empty — add PNG, JPEG, or WebP images to it.</p>
          )}
          {folderQuery.data?.files.length ? (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
              {folderQuery.data.files.map((file) => (
                <button key={file.name} type="button" disabled={readOnly}
                  aria-label={`Use ${file.name}`}
                  className="group overflow-hidden rounded-md border text-left focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
                  onClick={() => setEditor({ src: agentsApi.profilePictureContentUrl(companyId, file.name), title: `Crop ${file.name}` })}>
                  <img src={agentsApi.profilePictureContentUrl(companyId, file.name)} alt=""
                    loading="lazy" className="aspect-square size-full object-cover" />
                  <span className="block truncate px-2 py-1 text-xs text-muted-foreground group-hover:text-foreground">{file.name}</span>
                </button>
              ))}
            </div>
          ) : null}
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ImageOff className="size-3.5" /> Folder pictures are loaded into the same crop editor before saving.
          </p>
        </div>
      )}

      {editor && (
        <AgentProfilePictureEditor
          open
          imageSrc={editor.src}
          title={editor.title}
          initialShape={currentShape}
          onCancel={() => setEditor(null)}
          onSave={handleEditorSave}
        />
      )}
    </Card>
  );
}