import { DeviceModel } from "../../models/deviceModel";
import DeviceIcon from "../Devices/DeviceIcon";
import DeviceImage from "../Devices/DeviceImage";

/** The model's picture, or the icon of its category. */
const DevicePicture = ({ model, className = "w-16 h-16" }: { model: DeviceModel | null; className?: string }) => {
  const category = model?.categories[0];
  return (
    <div
      className={`${className} flex-shrink-0 rounded-xl bg-gray-50 dark:bg-gray-900 flex items-center justify-center p-1`}
    >
      <DeviceImage
        urls={model?.thumbnail ? [model.thumbnail] : []}
        alt={model ? `${model.brand} ${model.name}` : ""}
        className="object-contain w-full h-full"
        fallback={
          <DeviceIcon
            deviceType={category?.canonicalName ?? category?.name ?? ""}
            className="text-3xl text-gray-300 dark:text-gray-600"
          />
        }
      />
    </div>
  );
};

export default DevicePicture;
