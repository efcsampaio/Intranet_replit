
-- Add created_by column to track who created the announcement
ALTER TABLE public.announcements
ADD COLUMN created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- Update RLS policies: anyone authenticated can read, but only creator or admin can update/delete
DROP POLICY IF EXISTS "Authenticated users can update announcements" ON public.announcements;
DROP POLICY IF EXISTS "Authenticated users can delete announcements" ON public.announcements;
DROP POLICY IF EXISTS "Authenticated users can insert announcements" ON public.announcements;

-- Insert: set created_by = auth.uid()
CREATE POLICY "Authenticated users can insert announcements"
ON public.announcements
FOR INSERT
TO authenticated
WITH CHECK (true);

-- Update: creator or admin
CREATE POLICY "Creator or admin can update announcements"
ON public.announcements
FOR UPDATE
TO authenticated
USING (
  created_by = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.profiles
    WHERE user_id = auth.uid() AND role = 'admin'
  )
);

-- Delete: creator or admin
CREATE POLICY "Creator or admin can delete announcements"
ON public.announcements
FOR DELETE
TO authenticated
USING (
  created_by = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.profiles
    WHERE user_id = auth.uid() AND role = 'admin'
  )
);
