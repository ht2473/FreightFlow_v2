import { Link } from "@tanstack/react-router";
import { Share2 } from "lucide-react";
import { useState } from "react";
import { problemMessage } from "@/shared/api/client";
import { Button, Modal, Select, Skeleton } from "@/shared/ui";
import { toast } from "@/shared/ui/toast";
import { spaceOptions, useChange, useSpaces } from "./api";

type Props = { kind: "scenario" | "report"; id: string; title: string };

export function ShareButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onPress={() => setOpen(true)} aria-label={`Поделиться «${props.title}»`}>
        <Share2 size={14} aria-hidden />
        Поделиться
      </Button>
      {open && <Share {...props} close={() => setOpen(false)} />}
    </>
  );
}

function Share({ kind, id, title, close }: Props & { close: () => void }) {
  const spaces = useSpaces();
  const options = spaceOptions((spaces.data ?? []).filter((s) => s.role !== "reader"));
  const [choice, choose] = useState<string>();
  const target = choice ? options.find((o) => o.id === choice)?.id : options.length === 1 ? options[0]?.id : undefined;
  const change = useChange();
  const selected = spaces.data?.find((s) => s.id === target);
  return (
    <Modal
      isOpen
      onOpenChange={close}
      title="Поделиться с командой"
      description={title}
      actions={
        <>
          <Button onPress={close}>Отмена</Button>
          {spaces.isSuccess && options.length === 0 ? (
            <Link to="/workspaces" className="btn btn-primary">
              Создать пространство
            </Link>
          ) : (
            <Button
              variant="primary"
              isDisabled={!target || change.isPending || !spaces.isSuccess}
              onPress={() => {
                if (target)
                  change.mutate(
                    { action: kind === "report" ? "share_report" : "share_scenario", space: target, target: id },
                    {
                      onSuccess: () => {
                        toast.success("Доступ открыт. Управлять им можно в рабочих пространствах.");
                        close();
                      },
                    },
                  );
              }}
            >
              Открыть доступ
            </Button>
          )}
        </>
      }
    >
      {spaces.isPending ? (
        <Skeleton />
      ) : spaces.isError ? (
        <p role="alert">{problemMessage(spaces.error)}</p>
      ) : options.length === 0 ? (
        <p>Для публикации нужно своё пространство или роль редактора.</p>
      ) : (
        <>
          <Select label="Рабочее пространство" value={target ?? null} options={options} onChange={choose} />
          {selected && <p>Владелец группы — {selected.owner}.</p>}
          <p>
            {kind === "report"
              ? "Участники с правом на просмотр отчёта смогут скачать файл до истечения срока хранения."
              : "Участники с доступом к сценариям смогут посмотреть результат без изменения параметров."}
          </p>
        </>
      )}
    </Modal>
  );
}
