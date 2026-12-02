#include "store_boot.h"

store_boot_t store_boot_action(bool partition, bool mounted, store_flag_t flag)
{
    if (!partition) {
        return STORE_BOOT_ABSENT;
    }
    if (mounted) {  /* a store that mounts is never formatted, whatever the flag says (NVS may have been erased) */
        return flag == STORE_FLAG_ON ? STORE_BOOT_USE : STORE_BOOT_USE_SET_FLAG;
    }
    /* only a flag known to be absent allows a format; a flag stored as 0 is present */
    return flag == STORE_FLAG_ABSENT ? STORE_BOOT_FORMAT : STORE_BOOT_LEAVE_FAILED;
}
