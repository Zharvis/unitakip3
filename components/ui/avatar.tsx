import { Avatar as UiAvatar, AvatarFallback, AvatarImage } from "@ui-sdk/react/avatar";
import { cx } from "@/components/ui/cx";

export function Avatar({ className, ...props }: React.ComponentProps<typeof UiAvatar>) {
  return (
    <UiAvatar
      {...props}
      className={cx("relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-full [&>img]:size-full [&>img]:object-cover", className)}
    />
  );
}

export { AvatarFallback, AvatarImage };
