#include "../patch/native/trial.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
int main(void) {
    char file[]="/tmp/carplay-trial-XXXXXX";
    int fd=mkstemp(file); assert(fd>=0);
    assert(write(fd,"armed\n",6)==6); assert(fchmod(fd,0600)==0); close(fd);
    assert(setenv("CARPLAY_RESEARCH_READY","/nonexistent-research-ready",1)==0);
    assert(research_trial(file)==-1);
    assert(unsetenv("CARPLAY_RESEARCH_READY")==0);
    assert(research_trial(file)==0);
    assert(research_trial(file)==-1);
    fd=open(file,O_WRONLY|O_TRUNC); assert(fd>=0); assert(write(fd,"armed\n",6)==6); close(fd);
    assert(chmod(file,0644)==0); assert(research_trial(file)==-1);
    assert(chmod(file,0600)==0);
    char linkpath[128]; snprintf(linkpath,sizeof linkpath,"%s.link",file);
    assert(symlink(file,linkpath)==0); assert(research_trial(linkpath)==-1); unlink(linkpath);
    assert(link(file,linkpath)==0); assert(research_trial(file)==-1); unlink(linkpath);
    assert(research_trial(file)==0); unlink(file);
    assert(research_trial(file)==-1); assert(research_trial(NULL)==-1);
    puts("Trial: one attempt, persistence, modes, missing files, symlinks and hardlinks passed");
}
