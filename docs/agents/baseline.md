## Stock baseline

The SDK needs the stock `74.00.324A` files to check your project against. This project never ships them. It publishes only a path and md5 list (`baseline/74.00.324A.md5`) and the steps below. You extract the baseline from the official update file (`.up`) that you already have.

The `.up` file is a password-protected ZIP. The password is not published here. It is well known in the CMU community, and it is stored in the stock firmware: look for a 16-character string in `libsecurity.so`. Set it in `CMU_UP_PASS` before you run the extraction.

**Why it is not published here.** The password belongs to the vendor's update format, not to this project. In some countries, publishing a key that opens a protected file can be treated as distributing a circumvention tool, even when the key is already public. A takedown would hit the whole repository, not one line. So this project ships only its own work: the extraction steps, file lists and hashes, never the key and never vendor files.

Extraction gives you a read-only stock baseline for diffs, lint and preview. It does not let you build firmware: an unpacked, modified and repacked `.up` is rejected by the unit's update check. Revised packages never modify or redistribute `.up` files.

### Extract and import

Unpack the update file to get `rootfs.tar`. This step does not touch the file system you keep your project on, so any drive will do, NTFS included:

```sh
unzip -P "$CMU_UP_PASS" -p <ver>_update.up rootfs1upd/e0000000001.dat.gz | gunzip | gunzip > rootfs.tar
revised-sdk baseline import rootfs.tar
revised-sdk preview up --accept-opera-license --stock
```

`baseline import` unpacks the tar (also `.tar.gz`, `.tar.xz` and the other forms GNU tar detects) into the container volume `revised-sdk-baseline`. A volume is a Linux file system inside the container engine, so modes, numeric owners and symlinks survive, and the command needs no `sudo`. It then checks every listed file inside the container against the published md5 list and reports the same `baseline-missing` and `baseline-mismatch` findings as `baseline check`, with the paths. The exit code is not zero unless the baseline is genuine, unmodified `74.00.324A`. Only then does it record the volume in `.revised/local.toml`. A baseline that does not match is not genuine: do not use it. An import that does not verify is removed again, but only the volume that run created itself. That removal is best effort. If the engine refuses it, the command still reports the failed findings and the volume stays unrecorded. If the verifier cannot be started, written to or waited for, the command exits with an environment error and the volume is left behind unrecorded too. In both cases the next import stops and asks for `--replace`.

If the volume already exists, the command stops and names it. To import again, add `--replace`: `revised-sdk baseline import rootfs.tar --replace` deletes the volume first. Without `--replace` the command never deletes a volume that already exists: if the engine cannot say whether the volume exists, the command stops with that error instead of assuming it does not. A failed import removes only the volume it created in that same run (best effort: if the removal fails, the leftover volume makes the next import ask for `--replace`).

`preview up --stock` without a directory mounts the recorded volume read-only. A volume is only for the preview. `lint` and `build` apply `three-way` diffs to a baseline directory, so for those use the directory workflow below.

### Alternative: a baseline directory

Extract the tar onto a POSIX file system (Linux, WSL or the SDK container) instead of the volume. Do not extract on NTFS: it loses modes, owners and symlinks.

```sh
sudo mkdir -p stock/rootfs
sudo tar -xpf rootfs.tar --numeric-owner -C stock/rootfs
revised-sdk baseline check stock/rootfs
```

`baseline check` compares every listed file with the published md5 and reports `baseline-missing` and `baseline-mismatch` findings. It records the path in `.revised/local.toml`. `preview up --stock <dir>` always uses the directory you name. Without a directory, `--stock` takes the imported volume first and the recorded directory second.

### Mount read-only

- SDK container: bind it as `-v ./stock/rootfs:/rootfs:ro`.
- As an image: `mkfs.ext4 -d stock/rootfs rootfs.img 3G`, then `mount -o loop,ro,norecovery rootfs.img <dir>`.
- Windows: `wsl --mount <vhd> --vhd --bare`, then `mount -o ro,norecovery <device> <dir>`.

Search stock files only there. Never search the unit.
