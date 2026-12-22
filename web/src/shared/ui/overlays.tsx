import { X } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import {
  Tooltip as AriaTooltip,
  Dialog,
  DialogTrigger,
  Heading,
  Modal,
  ModalOverlay,
  OverlayArrow,
  Popover,
  TooltipTrigger,
} from "react-aria-components";
import { IconButton, popoverClass } from "./index";
import s from "./overlays.module.css";

/**
 * Ящик справа поверх страницы (карточка объекта): один и тот же из таблицы и с карты.
 * Esc и щелчок вне ящика закрывают его.
 */
export function Drawer({
  isOpen,
  onOpenChange,
  title,
  beforeTitle,
  subtitle,
  children,
  footer,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  beforeTitle?: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={onOpenChange} isDismissable className={s.drawerOverlay}>
      <Modal className={s.drawer} data-ff-drawer="">
        <Dialog className={s.drawerDialog}>
          <header className={s.drawerHeader}>
            <div className={s.drawerTitles}>
              {beforeTitle}
              <Heading slot="title" className={s.drawerTitle}>
                {title}
              </Heading>
              {subtitle && <div className={s.drawerSubtitle}>{subtitle}</div>}
            </div>
            <IconButton label="Закрыть" onPress={() => onOpenChange(false)}>
              <X size={18} />
            </IconButton>
          </header>
          <div className={s.drawerBody}>{children}</div>
          {footer && <footer className={s.drawerFooter}>{footer}</footer>}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

/** Подсказка при наведении и фокусе. Триггер — фокусируемый элемент React Aria. */
export function Tooltip({ content, children }: { content: ReactNode; children: ReactElement }) {
  return (
    <TooltipTrigger delay={500} closeDelay={100}>
      {children}
      <AriaTooltip className={s.tooltip} offset={8}>
        <OverlayArrow className={s.tooltipArrow}>
          <svg width={8} height={8} viewBox="0 0 8 8" aria-hidden>
            <path d="M0 0 L4 4 L8 0" />
          </svg>
        </OverlayArrow>
        {content}
      </AriaTooltip>
    </TooltipTrigger>
  );
}

/** Явный выход из всплывающей панели на сенсорном экране и с клавиатуры. */
export function PopoverTitle({ title, close }: { title: string; close: () => void }) {
  return (
    <header className={s.popoverTitle}>
      <Heading slot="title">{title}</Heading>
      <IconButton label="Закрыть панель" onPress={close}>
        <X size={18} />
      </IconButton>
    </header>
  );
}

/** Справка открывается по нажатию, в том числе без мыши. */
export function MethodPopover({
  title,
  trigger,
  children,
}: {
  title: string;
  trigger: ReactElement;
  children: ReactNode;
}) {
  return (
    <DialogTrigger>
      {trigger}
      <Popover className={`${popoverClass} ${s.helpPopover}`} placement="bottom end" containerPadding={12}>
        <Dialog className={s.help} aria-label={`Методика: ${title}`}>
          {({ close }) => (
            <>
              <PopoverTitle title={title} close={close} />
              {children}
            </>
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
