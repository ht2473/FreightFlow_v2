import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, IconButton, Modal } from "./index";

export function ConfirmDelete({
  label,
  description,
  onConfirm,
  pending,
  withText = false,
}: {
  label: string;
  description: string;
  onConfirm: () => void;
  pending: boolean;
  withText?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {withText ? (
        <Button size="sm" variant="danger" isDisabled={pending} onPress={() => setOpen(true)}>
          <Trash2 size={14} aria-hidden />
          {label}
        </Button>
      ) : (
        <IconButton label={label} isDisabled={pending} onPress={() => setOpen(true)}>
          <Trash2 size={15} />
        </IconButton>
      )}
      {open && (
        <Modal
          isOpen
          onOpenChange={setOpen}
          title={`${label}?`}
          description={description}
          actions={
            <>
              <Button onPress={() => setOpen(false)}>Отмена</Button>
              <Button
                variant="danger"
                isDisabled={pending}
                onPress={() => {
                  setOpen(false);
                  onConfirm();
                }}
              >
                Удалить
              </Button>
            </>
          }
        />
      )}
    </>
  );
}
